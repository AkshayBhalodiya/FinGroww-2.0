/**
 * 1H higher-timeframe alignment (G4), ported from FinGroww `agents/quant_filters.py`
 * `evaluate_htf_alignment`: EMA 21 and EMA 50 seeded with the SMA of the first `period` closes,
 * over the last 100 closed 1H bars. Needs 50 closed bars (plan override of the source's 25).
 */
import { OhlcvBar, round2 } from './indicators';

export interface HtfAlignment {
  aligned: boolean;
  ema21: number;
  ema50: number;
  reason?: 'INSUFFICIENT_HISTORY';
}

const MIN_BARS = 50;
const WINDOW = 100;

function smaSeededEmaLast(values: number[], period: number): number {
  const k = 2 / (period + 1);
  let e = values.slice(0, period).reduce((a, b) => a + b, 0) / period;
  for (let i = period; i < values.length; i++) e = values[i] * k + e * (1 - k);
  return e;
}

export function htfAlignment(bars1h: OhlcvBar[], side: 'LONG' | 'SHORT'): HtfAlignment {
  const closed = bars1h.filter((b) => b.isClosed !== false);
  if (closed.length < MIN_BARS) {
    return { aligned: false, ema21: NaN, ema50: NaN, reason: 'INSUFFICIENT_HISTORY' };
  }
  const closes = closed.slice(-WINDOW).map((b) => b.close);
  const e21 = smaSeededEmaLast(closes, 21);
  const e50 = smaSeededEmaLast(closes, 50);
  const last = closes[closes.length - 1];
  const aligned =
    side === 'LONG' ? last > e21 && e21 >= e50 : last < e21 && e21 <= e50;
  return { aligned, ema21: round2(e21), ema50: round2(e50) };
}
