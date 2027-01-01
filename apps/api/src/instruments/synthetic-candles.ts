import { CandleInterval, MarketCandleDto } from '@atp/types';

export const SYNTHETIC_CANDLE_SOURCE = 'SYNTHETIC_FIXTURE';
export const CANDLE_INTERVAL_MS: Record<CandleInterval, number> = {
  [CandleInterval.M1]: 60_000,
  [CandleInterval.M3]: 3 * 60_000,
  [CandleInterval.M5]: 5 * 60_000,
  [CandleInterval.M15]: 15 * 60_000,
  [CandleInterval.H1]: 60 * 60_000,
  [CandleInterval.D1]: 24 * 60 * 60_000,
};
export const DEFAULT_CANDLE_COUNT = 100;
export const MAX_CANDLE_COUNT = 500;

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function hashSymbol(symbol: string): number {
  return [...symbol].reduce((hash, character) => (hash * 31 + character.charCodeAt(0)) >>> 0, 7);
}

export function generateSyntheticCandles(
  instrumentId: string,
  symbol: string,
  interval: CandleInterval,
  from: Date,
  to: Date,
): MarketCandleDto[] {
  const intervalMs = CANDLE_INTERVAL_MS[interval];
  const firstOpen = Math.ceil(from.getTime() / intervalMs) * intervalMs;
  const endExclusive = Math.floor(to.getTime() / intervalMs) * intervalMs;
  const count = Math.max(0, (endExclusive - firstOpen) / intervalMs);
  if (count > MAX_CANDLE_COUNT) {
    throw new RangeError(`Candle range exceeds the maximum of ${MAX_CANDLE_COUNT} bars`);
  }

  const seed = hashSymbol(symbol);
  const basePrice = 80 + (seed % 2000);
  const priceAt = (barIndex: number): number => {
    const phase = barIndex + seed;
    return basePrice * (1 + Math.sin(phase * 0.031) * 0.015 + Math.cos(phase * 0.009) * 0.005);
  };

  return Array.from({ length: count }, (_, index) => {
    const openTime = firstOpen + index * intervalMs;
    const barIndex = Math.floor(openTime / intervalMs);
    const open = round2(priceAt(barIndex - 1));
    const close = round2(priceAt(barIndex));
    const range = Math.max(0.05, round2(basePrice * 0.001));
    return {
      instrumentId,
      interval,
      openTime: new Date(openTime).toISOString(),
      open,
      high: round2(Math.max(open, close) + range),
      low: round2(Math.max(0.05, Math.min(open, close) - range)),
      close,
      volume: 1000 + ((seed + barIndex * 97) % 50000),
      source: SYNTHETIC_CANDLE_SOURCE,
      isClosed: true,
    };
  });
}
