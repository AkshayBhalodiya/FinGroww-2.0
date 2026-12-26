import { ProviderCandle } from '../market-data/market-data.provider';
import { computeLevels } from './levels';

const DAY = 86400000;
function bars(n: number, first?: { high: number; low: number }, last = 100): ProviderCandle[] {
  return Array.from({ length: n }, (_, i) => ({
    time: new Date(Date.UTC(2026, 0, 1) + i * DAY),
    open: 100, high: i === 0 && first ? first.high : 105, low: i === 0 && first ? first.low : 95,
    close: i === n - 1 ? last : 100, volume: 1000,
  }));
}

describe('computeLevels', () => {
  it('computes classic pivots from the last 20 bars (H 110, L 90, C 100)', () => {
    const res = computeLevels(bars(20, { high: 110, low: 90 }, 100));
    expect(res).toMatchObject({ freshness: 'HISTORICAL', window: 20 });
    if (!('pivot' in res)) throw new Error('expected levels');
    expect(res.pivot).toBeCloseTo(100, 2);
    expect(res.support1).toBeCloseTo(90, 2);
    expect(res.resistance1).toBeCloseTo(110, 2);
    expect(res.support2).toBeCloseTo(80, 2);
    expect(res.resistance2).toBeCloseTo(120, 2);
  });

  it('returns unavailable with INSUFFICIENT_HISTORY for 19 bars', () => {
    expect(computeLevels(bars(19))).toEqual({ available: false, reason: 'INSUFFICIENT_HISTORY' });
  });
});
