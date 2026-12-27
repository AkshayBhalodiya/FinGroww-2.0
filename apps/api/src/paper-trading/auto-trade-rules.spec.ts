import { breakevenPrice, planEntry, planTrailingStop, protectiveOrder } from './auto-trade-rules';
import { computeFill } from './paper-fill';
import { SetupDirection } from '@atp/types';

const setup = { entryZone: { min: 995, max: 1005 }, stopLoss: 970, targets: [1045] };
const base = { ltp: 1000, setup, equity: 100_000, availableCash: 100_000, riskPercent: 1 };

describe('planEntry', () => {
  it('sizes by the capital cap and keeps the setup stop and first target', () => {
    expect(planEntry(base)).toEqual({ ok: true, quantity: 25, stopLoss: 970, target: 1045 });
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
