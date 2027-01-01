import { CandleInterval, MarketCandleDto } from '@atp/types';

const STEP_MS: Partial<Record<CandleInterval, number>> = {
  [CandleInterval.M1]: 60_000,
  [CandleInterval.M3]: 3 * 60_000,
  [CandleInterval.M5]: 5 * 60_000,
  [CandleInterval.M15]: 15 * 60_000,
};

/**
 * Groups sampled prices into candles. High and low are those of the samples, so a brief print between
 * two samples is missed, and there is no volume. Buckets start on the hour, which lines up with 09:15.
 */
export function ticksToCandles(ticks: Array<[number, number]>, symbol: string, interval: CandleInterval, now = Date.now()): MarketCandleDto[] {
  const step = STEP_MS[interval] ?? 5 * 60_000;
  const out: MarketCandleDto[] = [];
  let bucket = -1;
  for (const [time, price] of [...ticks].sort((a, b) => a[0] - b[0])) {
    if (!(price > 0)) continue;
    const start = Math.floor(time / step) * step;
    if (start !== bucket) {
      bucket = start;
      out.push({
        instrumentId: symbol,
        interval,
        openTime: new Date(start).toISOString(),
        open: price,
        high: price,
        low: price,
        close: price,
        volume: 0,
        source: 'NSE_SAMPLED_PRICES',
        isClosed: start + step <= now,
      });
      continue;
    }
    const candle = out[out.length - 1];
    candle.high = Math.max(candle.high, price);
    candle.low = Math.min(candle.low, price);
    candle.close = price;
  }
  return out;
}
