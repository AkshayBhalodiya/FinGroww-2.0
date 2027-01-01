import { chartReadings, ema, macd, rsi, supertrend, vwap } from '@atp/types';

const bar = (close: number, extra: Partial<{ high: number; low: number; volume: number; openTime: string }> = {}) => ({
  openTime: '2026-01-05T03:45:00.000Z',
  high: close + 1,
  low: close - 1,
  close,
  volume: 100,
  ...extra,
});

describe('chart indicators', () => {
  it('EMA starts from the simple average of the first period', () => {
    expect(ema([1, 2, 3, 4, 5], 3)).toEqual([null, null, 2, 3, 4]);
    expect(ema([1, 2], 3)).toEqual([null, null]);
  });

  it('RSI is 100 with only gains, 0 with only losses and 50 when they balance', () => {
    expect(rsi([1, 2, 3, 4], 3)[3]).toBe(100);
    expect(rsi([4, 3, 2, 1], 3)[3]).toBe(0);
    expect(rsi([10, 11, 10], 2)[2]).toBe(50);
    expect(rsi([1, 2, 3], 3)).toEqual([null, null, null]);
  });

  it('VWAP weighs typical price by volume and restarts on a new IST day', () => {
    const out = vwap([bar(10), bar(20, { volume: 300 }), bar(50, { openTime: '2026-01-06T03:45:00.000Z' })]);
    expect(out).toEqual([10, 17.5, 50]);
  });

  it('VWAP is null while there is no volume', () => {
    expect(vwap([bar(10, { volume: 0 })])).toEqual([null]);
  });

  it('Supertrend sits below a rising market and flips above after a fall', () => {
    const closes = [...Array.from({ length: 15 }, (_, i) => 100 + i * 2), 100, 90, 80];
    const out = supertrend(closes.map((c) => bar(c)), 10, 3);
    expect(out[14]).toMatchObject({ up: true });
    expect(out[14]!.value).toBeLessThan(closes[14]);
    expect(out[17]).toMatchObject({ up: false });
    expect(out[17]!.value).toBeGreaterThan(closes[17]);
    expect(out[8]).toBeNull();
  });
});

describe('MACD', () => {
  it('is flat for a flat series and positive while prices keep rising faster', () => {
    const flat = macd(Array(40).fill(100));
    expect([flat.line[39], flat.signal[39], flat.histogram[39]]).toEqual([0, 0, 0]);

    const rising = macd(Array.from({ length: 60 }, (_, i) => 100 + i * i * 0.05));
    expect(rising.line[59]!).toBeGreaterThan(0);
    expect(rising.histogram[59]!).toBeGreaterThan(0);
    expect(rising.line[24]).toBeNull();
    expect(rising.signal[32]).toBeNull();
    expect(rising.signal[33]).not.toBeNull();
  });
});

describe('chart readings', () => {
  const series = (closes: number[]) =>
    closes.map((close, i) => bar(close, { openTime: new Date(Date.UTC(2026, 0, 5, 3, 45) + i * 300_000).toISOString() }));
  const rising = series(Array.from({ length: 50 }, (_, i) => 100 + i));
  const falling = series(Array.from({ length: 50 }, (_, i) => 200 - i));

  it('reads a steady rise as bullish, with the stop below and the target above', () => {
    const read = chartReadings(rising)!;

    expect(read.bias).toBe('BULL');
    expect(read.readings.map((r) => r.name)).toEqual(['Trend', 'VWAP', 'Structure', 'Momentum']);
    expect(read.agree).toBe(4);
    expect(read.stop!).toBeLessThan(149);
    expect(read.target!).toBeGreaterThan(149);
  });

  it('mirrors that for a steady fall', () => {
    const read = chartReadings(falling)!;

    expect(read.bias).toBe('BEAR');
    expect(read.stop!).toBeGreaterThan(151);
    expect(read.target!).toBeLessThan(151);
  });

  it('leaves VWAP out of daily bars and offers no levels when nothing leans', () => {
    const daily = series(Array(50).fill(100)).map((b, i) => ({ ...b, openTime: new Date(Date.UTC(2026, 0, 1) + i * 86_400_000).toISOString() }));
    const read = chartReadings(daily)!;

    expect(read.readings.map((r) => r.name)).toEqual(['Trend', 'Structure', 'Momentum']);
    expect(read).toMatchObject({ bias: 'NEUTRAL', score: 0, stop: null, target: null });
  });

  it('says how wide the last 14 bars are against all the bars shown', () => {
    // Forty bars with one width, then fourteen with another.
    const widths = (before: number, after: number) =>
      series(Array(54).fill(100)).map((b, i) => {
        const half = i < 40 ? before : after;
        return { ...b, high: 100 + half, low: 100 - half };
      });

    expect(chartReadings(widths(1, 1))!.volatility).toEqual({ atr: 2, atrPct: 2, level: 'NORMAL' });
    expect(chartReadings(widths(2, 0.5))!.volatility).toMatchObject({ atr: 1, level: 'QUIET' });
    expect(chartReadings(widths(0.5, 2))!.volatility).toMatchObject({ atr: 4, level: 'WIDE' });
  });

  it('needs 35 bars', () => {
    expect(chartReadings(rising.slice(0, 34))).toBeNull();
  });
});
