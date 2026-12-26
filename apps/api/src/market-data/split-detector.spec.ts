import { ProviderCandle } from './market-data.provider';
import { flagSuspectedSplits } from './split-detector';

function bars(closes: number[], volumes: number[]): ProviderCandle[] {
  return closes.map((c, i) => ({
    time: new Date(Date.UTC(2026, 0, 1 + i)),
    open: c, high: c, low: c, close: c, volume: volumes[i],
  }));
}

describe('flagSuspectedSplits', () => {
  it('flags a bar whose price halves while volume doubles', () => {
    expect(flagSuspectedSplits(bars([100, 101, 50, 51], [1000, 1000, 2000, 2000]))).toEqual([2]);
  });

  it('does not flag a large price fall with normal volume (a real move)', () => {
    expect(flagSuspectedSplits(bars([100, 101, 60, 61], [1000, 1000, 1000, 1000]))).toEqual([]);
  });

  it('returns nothing for empty or single-bar input', () => {
    expect(flagSuspectedSplits([])).toEqual([]);
    expect(flagSuspectedSplits(bars([100], [1000]))).toEqual([]);
  });
});
