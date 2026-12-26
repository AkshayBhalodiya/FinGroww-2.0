import { ProviderCandle } from '../market-data/market-data.provider';
import { computeRow, EodRow } from './eod-screener';

const DAY = 86400000;
const START = Date.UTC(2026, 0, 1);

/** Builds ascending daily bars; gapDays[i] is the number of calendar days between bar i-1 and bar i. */
function bars(
  specs: Array<{ close: number; high?: number; low?: number; volume: number }>,
  gapDays: number[] = [],
): ProviderCandle[] {
  let t = START;
  return specs.map((s, i) => {
    if (i > 0) t += (gapDays[i] ?? 1) * DAY;
    return { time: new Date(t), open: s.close, high: s.high ?? s.close + 1, low: s.low ?? s.close - 1, close: s.close, volume: s.volume };
  });
}

const flat = (n: number, volume = 1000) => Array.from({ length: n }, () => ({ close: 100, high: 101, low: 99, volume }));

describe('computeRow', () => {
  it('leaves the 52-week high and low null with INSUFFICIENT_HISTORY below 252 bars (Review Focus 1)', () => {
    const row = computeRow('X', bars(flat(100))) as EodRow;
    expect(row.high52).toBeNull();
    expect(row.low52).toBeNull();
    expect(row.historyReason).toBe('INSUFFICIENT_HISTORY');
  });

  it('skips a symbol whose bars contain a suspected split (Review Focus 3)', () => {
    const specs = flat(252);
    specs[200] = { close: 50, high: 51, low: 49, volume: 2000 };
    expect(computeRow('X', bars(specs))).toEqual({ skipped: true, reason: 'SPLIT_SUSPECTED' });
  });

  it('computes the prior-19-bar breakout level and the 19-bar volume ratio', () => {
    const specs = [
      ...Array.from({ length: 19 }, () => ({ close: 95, high: 100, low: 90, volume: 1000 })),
      { close: 101, high: 101, low: 99, volume: 1600 },
    ];
    const row = computeRow('X', bars(specs)) as EodRow;
    expect(row.breakoutLevel).toBe(100);
    expect(row.volumeRatio).toBe(1.6);
    expect(row.changePercent).toBeCloseTo(((101 - 95) / 95) * 100, 1);
  });

  it('uses the last 20 bars whatever their dates (Review Focus 2: weekend gap)', () => {
    const specs = [
      ...Array.from({ length: 19 }, () => ({ close: 95, high: 100, low: 90, volume: 1000 })),
      { close: 101, high: 101, low: 99, volume: 1600 },
    ];
    const gaps = specs.map((_, i) => (i === 10 ? 3 : 1));
    const withGap = computeRow('X', bars(specs, gaps)) as EodRow;
    const noGap = computeRow('X', bars(specs)) as EodRow;
    expect(withGap.breakoutLevel).toBe(noGap.breakoutLevel);
    expect(withGap.volumeRatio).toBe(noGap.volumeRatio);
  });
});
