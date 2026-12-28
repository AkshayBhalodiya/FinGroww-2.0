import { ema, rsi, supertrend, vwap } from '@atp/types';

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
