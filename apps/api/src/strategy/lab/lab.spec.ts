import { OhlcvBar } from '../indicators';
import { judge, simulate, summarize, LabTrade } from './engine';
import { LAB_STRATEGIES, LabStrategy } from './strategies';

const DAY = 86_400_000;
function bar(i: number, open: number, high: number, low: number, close: number, volume = 1000): OhlcvBar {
  return { openTime: new Date(Date.UTC(2024, 0, 1, 3, 45) + i * DAY).toISOString(), open, high, low, close, volume, isClosed: true };
}

/** Signals on bar 0 only, so each case controls what happens next. */
function once(stop: number, target?: number, maxHold = 10): LabStrategy {
  return {
    id: 'TEST', name: 'Test', horizon: 'SWING', interval: '1d', rules: '', maxHold, warmup: 0,
    prepare: () => ({ signal: (i) => (i === 0 ? { stop, target } : null) }),
  };
}

describe('lab simulate', () => {
  it('enters at the next open, never at the signal close', () => {
    const trades = simulate(once(90, 120), [bar(0, 100, 101, 99, 100), bar(1, 105, 121, 104, 120)], 'X');
    expect(trades).toHaveLength(1);
    expect(trades[0].entry).toBe(105);
    expect(trades[0].exit).toBe(120);
    expect(trades[0].reason).toBe('TARGET');
  });

  it('takes the stop when one bar touches both stop and target', () => {
    const [t] = simulate(once(95, 110), [bar(0, 100, 101, 99, 100), bar(1, 100, 112, 94, 100)], 'X');
    expect(t.reason).toBe('STOP');
    expect(t.exit).toBe(95);
  });

  it('fills a gap through the stop at the open, not at the stop', () => {
    const [t] = simulate(once(95, 130), [bar(0, 100, 101, 99, 100), bar(1, 100, 101, 99, 100), bar(2, 80, 82, 78, 81)], 'X');
    expect(t.exit).toBe(80);
    expect(t.r).toBeLessThan(-3);
  });

  it('charges costs, so a flat trade loses money', () => {
    const [t] = simulate(once(90, undefined, 1), [bar(0, 100, 101, 99, 100), bar(1, 100, 101, 99, 100)], 'X');
    expect(t.reason).toBe('TIME');
    expect(t.r).toBeLessThan(0);
  });

  it('skips a signal whose next open is already below the stop', () => {
    expect(simulate(once(95), [bar(0, 100, 101, 99, 100), bar(1, 94, 96, 93, 95)], 'X')).toHaveLength(0);
  });

  it('does not count a trade that is still open at the end of the data', () => {
    expect(simulate(once(90, 130), [bar(0, 100, 101, 99, 100), bar(1, 100, 101, 99, 100)], 'X')).toHaveLength(0);
  });
});

describe('lab judge', () => {
  const trades = (n: number, r: number, year: number): LabTrade[] =>
    Array.from({ length: n }, (_, i) => ({
      symbol: 'X', entryTime: Date.UTC(year, 0, 1) + i * DAY, exitTime: Date.UTC(year, 0, 2) + i * DAY,
      entry: 100, exit: 100, stop: 90, r, reason: 'TIME' as const,
    }));
  const split = Date.UTC(2024, 0, 1);
  const mixed = (year: number, n: number) => [...trades(n, 1.5, year), ...trades(n, -1, year)];

  it('passes only when both periods make money', () => {
    expect(judge([...mixed(2022, 60), ...mixed(2025, 30)], split).passed).toBe(true);
  });

  it('fails a strategy that stopped working in the newer period, however good the old one was', () => {
    const v = judge([...mixed(2022, 60), ...trades(40, 0.5, 2025), ...trades(40, -1, 2025)], split);
    expect(v.passed).toBe(false);
    expect(v.reasons.join(' ')).toMatch(/newer period/i);
  });

  it('fails a high win rate that still loses money', () => {
    const v = judge([...trades(90, 0.1, 2022), ...trades(30, -1, 2022), ...trades(45, 0.1, 2025), ...trades(15, -1, 2025)], split);
    expect(summarize(trades(90, 0.1, 2022).concat(trades(30, -1, 2022))).winRate).toBe(75);
    expect(v.passed).toBe(false);
  });

  it('fails when there are too few trades to tell', () => {
    expect(judge([...mixed(2022, 10), ...mixed(2025, 5)], split).passed).toBe(false);
  });
});

describe('lab strategies', () => {
  it('covers intraday, swing and long term', () => {
    expect(new Set(LAB_STRATEGIES.map((s) => s.horizon))).toEqual(new Set(['INTRADAY', 'SWING', 'LONG_TERM']));
  });

  /** A signal must not change when later bars are added, otherwise the backtest is reading the future. */
  it.each(LAB_STRATEGIES.map((s) => [s.id, s] as const))('%s does not look ahead', (_id, strategy) => {
    let seed = 7;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    let price = 100;
    const bars: OhlcvBar[] = [];
    for (let i = 0; i < 900; i++) {
      const day = Math.floor(i / (strategy.interval === '15m' ? 25 : 1));
      const slot = strategy.interval === '15m' ? i % 25 : 0;
      const open = price;
      price = Math.max(10, price * (1 + (rand() - 0.47) * 0.03));
      bars.push({
        openTime: new Date(Date.UTC(2022, 0, 1, 3, 45) + day * DAY + slot * 900_000).toISOString(),
        open, high: Math.max(open, price) * 1.004, low: Math.min(open, price) * 0.996, close: price,
        volume: 1000 + rand() * 4000, isClosed: true,
      });
    }
    const full = strategy.prepare(bars);
    for (let i = strategy.warmup; i < bars.length; i += 11) {
      expect(strategy.prepare(bars.slice(0, i + 1)).signal(i)).toEqual(full.signal(i));
    }
  });
});
