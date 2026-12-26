import { CandleInterval } from '@atp/types';
import { generateSyntheticCandles, MAX_CANDLE_COUNT } from './synthetic-candles';

describe('generateSyntheticCandles', () => {
  const from = new Date('2026-12-01T00:00:00.000Z');
  const to = new Date('2026-12-01T00:30:00.000Z');

  it('returns deterministic, closed OHLC bars for the requested interval', () => {
    const candles = generateSyntheticCandles(
      'instrument-id',
      'RELIANCE',
      CandleInterval.M15,
      from,
      to,
    );

    expect(candles).toHaveLength(2);
    expect(candles).toEqual(
      generateSyntheticCandles('instrument-id', 'RELIANCE', CandleInterval.M15, from, to),
    );
    for (const candle of candles) {
      expect(candle.isClosed).toBe(true);
      expect(candle.source).toBe('SYNTHETIC_FIXTURE');
      expect(candle.high).toBeGreaterThanOrEqual(Math.max(candle.open, candle.close));
      expect(candle.low).toBeLessThanOrEqual(Math.min(candle.open, candle.close));
      expect(candle.volume).toBeGreaterThan(0);
    }
  });

  it('rejects ranges larger than the supported bar limit', () => {
    const end = new Date(from.getTime() + (MAX_CANDLE_COUNT + 1) * 15 * 60_000);
    expect(() =>
      generateSyntheticCandles('instrument-id', 'RELIANCE', CandleInterval.M15, from, end),
    ).toThrow(`Candle range exceeds the maximum of ${MAX_CANDLE_COUNT} bars`);
  });
});
