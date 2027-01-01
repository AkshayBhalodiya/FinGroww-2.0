import { longTermMetrics } from './long-term';

/** Daily bars ending today-ish, one per calendar day step of 1.45 so 253 bars span about a year. */
const bars = (closes: number[]) =>
  closes.map((close, i) => ({ time: new Date(Date.UTC(2023, 0, 1) + i * 1.45 * 86_400_000), open: close, high: close, low: close, close, volume: 1000 }));

describe('longTermMetrics', () => {
  it('needs a year of bars', () => {
    expect(longTermMetrics(bars(Array(252).fill(100)))).toBeNull();
  });

  it('gives a steady riser a strong record', () => {
    const closes = Array.from({ length: 756 }, (_, i) => 100 * 1.0007 ** i);
    const m = longTermMetrics(bars(closes))!;

    expect(m.return1y).toBeCloseTo((1.0007 ** 252 - 1) * 100, 1);
    expect(m.cagr).toBeGreaterThan(15);
    expect(m.offHigh).toBe(0);
    expect(m.aboveAverage).toBeGreaterThan(0);
    expect(m.volatility).toBeLessThan(1);
    expect(m.maxDrawdown).toBe(0);
    expect(m.score).toBeGreaterThanOrEqual(90);
    expect(m.zone).toBe('NEAR_HIGH');
  });

  it('marks a stock under its 200-day average after a fall', () => {
    const closes = [...Array.from({ length: 500 }, () => 200), ...Array.from({ length: 100 }, (_, i) => 200 - i)];
    const m = longTermMetrics(bars(closes))!;

    expect(m.offHigh).toBeCloseTo(-49.5, 1);
    expect(m.maxDrawdown).toBeCloseTo(-49.5, 1);
    expect(m.zone).toBe('BELOW_AVERAGE');
    expect(m.score).toBeLessThan(40);
  });

  it('calls a dip that stays above the average a pullback', () => {
    const closes = [...Array.from({ length: 600 }, (_, i) => 100 + i * 0.5), ...Array.from({ length: 10 }, (_, i) => 399 - i * 4)];

    expect(longTermMetrics(bars(closes))!.zone).toBe('PULLBACK');
  });

  it('leaves the yearly growth rate empty with under two years of history', () => {
    expect(longTermMetrics(bars(Array(300).fill(100)))!.cagr).toBeNull();
  });

  it('rejects history with a jump that looks like a bad split adjustment', () => {
    expect(longTermMetrics(bars([...Array(300).fill(1000), ...Array(10).fill(200)]))).toBeNull();
  });
});
