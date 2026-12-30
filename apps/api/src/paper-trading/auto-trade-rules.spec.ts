import { breakevenPrice, marketTrendGate, planEntry, planTrailingStop, protectiveOrder, trendStrength } from './auto-trade-rules';
import { planLabEntry } from './auto-trade-rules';
import { computeFill } from './paper-fill';
import { SetupDirection } from '@atp/types';

const setup = { entryZone: { min: 995, max: 1005 }, stopLoss: 970, targets: [1045] };
const base = { ltp: 1000, setup, equity: 100_000, availableCash: 100_000, riskPercent: 1 };

describe('planEntry', () => {
  it('sizes by the capital cap, books at T2 and trails against T1', () => {
    const plan = planEntry({ ...base, setup: { ...setup, targets: [1045, 1080] } });
    expect(plan).toEqual({ ok: true, quantity: 25, stopLoss: 970, target: 1080, trailTarget: 1045 });
  });

  it('books at T1 when a setup has only one target', () => {
    expect(planEntry(base)).toMatchObject({ target: 1045, trailTarget: 1045 });
  });

  it('sizes by capital only in BALANCE mode', () => {
    expect(planEntry({ ...base, riskPercent: 0.01, sizing: 'BALANCE' })).toMatchObject({ ok: true, quantity: 25 });
  });

  it('counts costs inside the risk budget', () => {
    const plan = planEntry({ ...base, riskPercent: 0.5 });
    // (500 - 40) / (30 + 1.6) = 14.5
    expect(plan).toMatchObject({ ok: true, quantity: 14 });
  });

  it.each([
    ['outside the entry zone', { ltp: 1030 }],
    ['at or below the stop', { ltp: 990, setup: { ...setup, stopLoss: 992 } }],
    ['target already reached', { setup: { ...setup, targets: [999] } }],
    ['reward:risk too low', { setup: { ...setup, targets: [1010] } }],
    ['risk budget buys no share', { equity: 3_000, availableCash: 3_000 }],
    ['not enough cash', { availableCash: 500 }],
    ['costs eat the reward', { equity: 8_000, availableCash: 8_000 }],
    ['no target', { setup: { ...setup, targets: [] } }],
  ])('skips when %s', (_label, override) => {
    expect(planEntry({ ...base, ...override }).ok).toBe(false);
  });
});

describe('trendStrength', () => {
  const now = new Date('2026-06-15T05:00:00Z');
  const bars = (step: (i: number) => number) =>
    Array.from({ length: 60 }, (_, i) => {
      const close = step(i);
      return { time: new Date(now.getTime() - (60 - i) * 86_400_000), open: close, high: close + 1, low: close - 1, close, volume: 1 };
    });

  it('is high in a steady climb and low when price only moves back and forth', () => {
    expect(trendStrength(bars((i) => 100 + 2 * i), now)!).toBeGreaterThan(22);
    expect(trendStrength(bars((i) => 100 + (i % 2)), now)!).toBeLessThan(22);
  });

  it('ignores the bar still forming today', () => {
    const climbing = bars((i) => 100 + 2 * i);
    const crash = { time: now, open: 100, high: 101, low: 1, close: 2, volume: 1 };
    expect(trendStrength([...climbing, crash], now)).toBe(trendStrength(climbing, now));
  });

  it('is unknown without enough history', () => {
    expect(trendStrength(bars((i) => 100 + i).slice(-10), now)).toBeNull();
    expect(trendStrength(null, now)).toBeNull();
  });
});

describe('marketTrendGate', () => {
  const now = new Date('2026-06-15T05:00:00Z');
  /** Daily bars ending yesterday, oldest first. */
  const series = (closes: number[]) =>
    closes.map((close, i) => ({ time: new Date(now.getTime() - (closes.length - i) * 86_400_000), close }));
  const rising = series(Array.from({ length: 210 }, (_, i) => 100 + i));

  it('checks a shorter average when asked', () => {
    const dipped = series(Array.from({ length: 210 }, (_, i) => (i < 180 ? 100 + i : 279 - (i - 179) * 2)));
    expect(marketTrendGate(dipped, now)).toEqual({ allowed: true });
    expect(marketTrendGate(dipped, now, 50)).toMatchObject({ allowed: false, reason: expect.stringContaining('50-day average') });
  });

  it('allows buys when the last close is above the 200-day average', () => {
    expect(marketTrendGate(rising, now)).toEqual({ allowed: true });
  });
  it('blocks buys below the average', () => {
    const falling = series(Array.from({ length: 210 }, (_, i) => 400 - i));
    expect(marketTrendGate(falling, now)).toMatchObject({ allowed: false, reason: expect.stringContaining('below') });
  });
  it("ignores today's unfinished bar", () => {
    expect(marketTrendGate([...rising, { time: now, close: 1 }], now)).toEqual({ allowed: true });
  });
  it.each([
    ['no data', null],
    ['fewer than 200 days', rising.slice(-150)],
    ['data older than 10 days', rising.slice(0, -15)],
  ])('blocks buys with %s', (_label, bars) => {
    expect(marketTrendGate(bars, now)).toMatchObject({ allowed: false, dataMissing: true });
  });
});

describe('breakevenPrice', () => {
  it('is the price where selling returns at least what buying cost, after slippage and charges', () => {
    const buy = computeFill(SetupDirection.BUY, 1000, 25);
    const sell = computeFill(SetupDirection.SELL, breakevenPrice(buy.fillPrice, 25), 25);
    const net = buy.cashDelta + sell.cashDelta;
    expect(net).toBeGreaterThanOrEqual(0);
    expect(net).toBeLessThan(1);
  });
});

describe('planTrailingStop', () => {
  const pos = { averagePrice: 1000, quantity: 25, stopLoss: 970, target: 1100 };

  it('does nothing below 45% progress', () => {
    expect(planTrailingStop({ ...pos, ltp: 1040 })).toBeNull();
  });
  it('moves to cost-covering breakeven at 45%', () => {
    expect(planTrailingStop({ ...pos, ltp: 1050 })).toEqual({ stopLoss: breakevenPrice(1000, 25), stage: 'BREAKEVEN_LOCKED' });
  });
  it('locks 70% of the running profit at 75%', () => {
    expect(planTrailingStop({ ...pos, ltp: 1080 })).toEqual({ stopLoss: 1056, stage: 'LOCK_70_PCT_PROFIT' });
  });
  it('never lowers the stop', () => {
    expect(planTrailingStop({ ...pos, ltp: 1080, stopLoss: 1060 })).toBeNull();
  });
  it('never sets a stop at or above the live price', () => {
    // Breakeven is above the price here, so moving the stop would exit at once.
    expect(planTrailingStop({ averagePrice: 1000, quantity: 1, stopLoss: 990, target: 1020, ltp: 1010 })).toBeNull();
  });
});

describe('protectiveOrder', () => {
  const buy = (stopLoss?: number) => ({ side: 'BUY', quantity: 10, stopLoss, targetPrice: undefined });
  const sell = { side: 'SELL', quantity: 10 };

  it('ignores stops that belonged to an already closed position', () => {
    expect(protectiveOrder([buy(900), sell, buy()])).toBeUndefined();
  });
  it('keeps the earlier stop when a later add has none', () => {
    expect(protectiveOrder([buy(900), buy()])).toMatchObject({ stopLoss: 900 });
  });
});

describe('planLabEntry', () => {
  const base = { signal: { close: 100, stop: 90 }, equity: 100_000, availableCash: 100_000, riskPercent: 1 };

  it('sizes by the risk budget and carries the strategy stop with no target', () => {
    const plan = planLabEntry({ ...base, ltp: 101 });
    expect(plan).toEqual({ ok: true, quantity: 86, stopLoss: 90 });
  });

  it('does not chase a price that ran more than 3% above the signal close', () => {
    expect(planLabEntry({ ...base, ltp: 103.5 }).ok).toBe(false);
  });

  it('skips when price is already at the stop', () => {
    expect(planLabEntry({ ...base, ltp: 90 }).ok).toBe(false);
  });
});

import { computeAdaptiveRiskMultiplier } from './auto-trade-rules';

describe('computeAdaptiveRiskMultiplier', () => {
  it('scales down on loss streaks and boosts modestly on 3+ win streaks', () => {
    expect(computeAdaptiveRiskMultiplier([])).toBe(1);
    expect(computeAdaptiveRiskMultiplier([-120])).toBe(0.75);
    expect(computeAdaptiveRiskMultiplier([-120, -80])).toBe(0.5);
    expect(computeAdaptiveRiskMultiplier([200, -100])).toBe(1);
    expect(computeAdaptiveRiskMultiplier([100, 150, 220])).toBe(1.15);
  });
});
