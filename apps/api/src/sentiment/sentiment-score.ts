import { SentimentFactorDto, SentimentIndexDto } from '@atp/types';
import { computeAtr, computeEma } from '../strategy/indicators';

/** Weights of the five readings; together they run from -100 to +100. */
const WEIGHT = { average: 25, ema: 20, day: 20, pcr: 15, breadth: 20 } as const;
const IST_MS = 5.5 * 3_600_000;

export interface SentimentInput {
  underlying: string;
  /** 5-minute bars, oldest first, over enough days to warm up the EMAs. */
  bars: Array<{ time: Date; high: number; low: number; close: number }>;
  dayChangePct: number | null;
  /** Only from a live option chain. */
  pcr: number | null;
  advances: number;
  declines: number;
  support?: number | null;
  resistance?: number | null;
  daysToExpiry?: number | null;
}

/** Our own bands for the 5-minute ATR as a percent of the price: under 0.1 is quiet, over 0.2 is high. */
const volatilityOf = (pct: number) => (pct < 0.1 ? 'QUIET' : pct > 0.2 ? 'HIGH' : 'NORMAL');

const istDate = (time: Date) => new Date(time.getTime() + IST_MS).toISOString().slice(0, 10);

/** A reading of `full` or beyond earns the whole weight. */
function factor(key: SentimentFactorDto['key'], value: number | null, full: number): SentimentFactorDto {
  const weight = WEIGHT[key];
  const score = value === null ? null : Math.round(Math.max(-1, Math.min(1, value / full)) * weight) || 0;
  return { key, weight, value: value === null ? null : Math.round(value * 100) / 100, score };
}

/**
 * A review-only reading of which way an index leans. Our own scoring; nothing buys or sells on it.
 * The index has no traded volume, so the session average stands where futures VWAP would.
 */
export function scoreSentiment(input: SentimentInput): SentimentIndexDto {
  const last = input.bars[input.bars.length - 1];
  const session = last ? input.bars.filter((b) => istDate(b.time) === istDate(last.time)) : [];
  const average = session.length ? session.reduce((sum, b) => sum + (b.high + b.low + b.close) / 3, 0) / session.length : null;
  const closes = input.bars.map((b) => b.close);
  const fast = computeEma(closes, 9);
  const slow = computeEma(closes, 21);
  const traded = input.advances + input.declines;
  const atr = computeAtr(input.bars);
  const atrPct = atr === null || !last ? null : Math.round((atr / last.close) * 10_000) / 100;

  const factors = [
    factor('average', last && average ? ((last.close - average) / average) * 100 : null, 0.3),
    factor('ema', fast !== null && slow ? ((fast - slow) / slow) * 100 : null, 0.1),
    factor('day', input.dayChangePct, 1),
    factor('pcr', input.pcr === null ? null : input.pcr - 1, 0.3),
    factor('breadth', traded > 0 ? ((input.advances - input.declines) / traded) * 100 : null, 100),
  ];
  // PCR is shown as the ratio itself, not its distance from 1.
  factors[3].value = input.pcr;

  const counted = factors.filter((f) => f.score !== null);
  const score = counted.reduce((sum, f) => sum + (f.score ?? 0), 0);
  const label =
    counted.length < 3 ? 'NOT ENOUGH DATA'
    : score >= 35 ? 'STRONGLY BULLISH'
    : score >= 12 ? 'BULLISH'
    : score <= -35 ? 'STRONGLY BEARISH'
    : score <= -12 ? 'BEARISH'
    : 'SIDEWAYS';
  return {
    underlying: input.underlying,
    score,
    label,
    factors,
    barTime: last ? last.time.toISOString() : null,
    price: last?.close ?? null,
    dayChangePct: input.dayChangePct,
    atr,
    atrPct,
    volatility: atrPct === null ? null : volatilityOf(atrPct),
    daysToExpiry: input.daysToExpiry ?? null,
    support: input.support ?? null,
    resistance: input.resistance ?? null,
  };
}
