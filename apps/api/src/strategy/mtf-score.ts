/**
 * 100-point multi-timeframe scorer (G2), ported from FinGroww `agents/mtf_quant_engine.py`
 * `evaluate_100pt_mtf_setup`. Points rules are the source's; the options component and the
 * threshold follow plan decision D2:
 *   - no options data: options = 0, maxPossible = 90, threshold = 0.75 * 90 = 67.5
 *   - options data with a pcr: options = 10 or 4, maxPossible = 100, threshold = 75
 * Only closed bars are used. The live price is appended to the 15M closes for EMA, RSI and MACD,
 * as the source does; ATR, VWAP, Fibonacci and Supertrend use candles only.
 */
import { OhlcvBar, computeVwap, round2 } from './indicators';
import { computeMacd, computeRsi, computeSupertrend } from './indicators-extended';

export type MtfDecision = 'NO_TRADE' | 'LONG' | 'SHORT';

export interface MtfScoreInput {
  bars1h: OhlcvBar[];
  bars15m: OhlcvBar[];
  bars5m: OhlcvBar[];
  livePrice: number;
  optionsData?: { pcr?: number; oiChangePercent?: number };
}

export interface MtfScoreResult {
  decision: MtfDecision;
  total: number;
  maxPossible: 90 | 100;
  optionsAvailable: boolean;
  points: { trend1h: number; structure15m: number; breakout: number; entry5m: number; options: number };
  threshold: number;
}

const MIN_15M_BARS = 20;
const MIN_1H_BARS = 20;
const MIN_5M_BARS = 10;

function closedOnly(bars: OhlcvBar[]): OhlcvBar[] {
  return bars.filter((b) => b.isClosed !== false);
}

function round4(value: number): number {
  return Math.round((value + Number.EPSILON) * 10000) / 10000;
}

/** EMA seeded with the first value, unrounded, returning the latest value (source `compute_ema`). */
function emaLast(values: number[], period: number): number {
  const k = 2 / (period + 1);
  let e = values[0];
  for (let i = 1; i < values.length; i++) e = values[i] * k + e * (1 - k);
  return e;
}

/** Source `compute_atr`: simple mean of the last `period` true ranges, rounded to 4 places. */
function simpleAtr(bars: OhlcvBar[], period = 14): number {
  if (bars.length < 2) return 0;
  const trs: number[] = [];
  for (let i = 1; i < bars.length; i++) {
    const prevClose = bars[i - 1].close;
    trs.push(Math.max(bars[i].high - bars[i].low, Math.abs(bars[i].high - prevClose), Math.abs(bars[i].low - prevClose)));
  }
  const window = trs.slice(-period);
  return round4(window.reduce((a, b) => a + b, 0) / Math.max(window.length, 1));
}

/** Source `compute_fibonacci_levels`: retracement levels of the last `lookback` bars. */
function fibLevels(bars: OhlcvBar[], lookback = 30): { level382: number; level618: number } {
  const window = bars.slice(-lookback);
  if (window.length === 0) return { level382: 0, level618: 0 };
  const high = Math.max(...window.map((b) => b.high));
  const low = Math.min(...window.map((b) => b.low));
  const diff = Math.max(high - low, 0);
  return { level382: round2(high - 0.382 * diff), level618: round2(high - 0.618 * diff) };
}

const NO_POINTS = { trend1h: 0, structure15m: 0, breakout: 0, entry5m: 0, options: 0 };

export function scoreMtfSetup(input: MtfScoreInput): MtfScoreResult {
  const pcr = input.optionsData?.pcr;
  const optionsAvailable = typeof pcr === 'number' && Number.isFinite(pcr);
  const maxPossible = optionsAvailable ? 100 : 90;
  const threshold = 0.75 * maxPossible;

  const bars15m = closedOnly(input.bars15m);
  const bars1h = closedOnly(input.bars1h);
  const bars5m = closedOnly(input.bars5m);
  const live = input.livePrice;

  if (!Number.isFinite(live) || live <= 0 || bars15m.length < MIN_15M_BARS) {
    return { decision: 'NO_TRADE', total: 0, maxPossible, optionsAvailable, points: { ...NO_POINTS }, threshold };
  }

  const closes15 = [...bars15m.map((b) => b.close), live];
  const ema9 = emaLast(closes15, 9);
  const ema21 = emaLast(closes15, 21);
  const rsi14 = computeRsi(closes15, 14).at(-1) as number;
  const macdHist = computeMacd(closes15).hist.at(-1) as number;
  const st15Dir = computeSupertrend(bars15m, 10, 3).at(-1)?.direction ?? 1;
  const vwap15 = computeVwap(bars15m.slice(-30));
  const atr14 = simpleAtr(bars15m, 14);
  const fib = fibLevels(bars15m, 30);
  const isLong = ema9 > ema21;

  // 1H trend (max 20)
  let trend1h = 0;
  if (bars1h.length >= MIN_1H_BARS) {
    const closes1h = bars1h.map((b) => b.close);
    const e9 = emaLast(closes1h, 9);
    const e21 = emaLast(closes1h, 21);
    const stBull = computeSupertrend(bars1h, 10, 3).at(-1)?.direction === 1;
    if (isLong) {
      if (e9 > e21) trend1h += 12;
      if (stBull) trend1h += 8;
    } else {
      if (e9 < e21) trend1h += 12;
      if (!stBull) trend1h += 8;
    }
  }

  // 15M structure and momentum (max 30)
  let structure15m = 0;
  if ((isLong && ema9 > ema21) || (!isLong && ema9 < ema21)) structure15m += 10;
  if (vwap15 !== null && ((isLong && live >= vwap15) || (!isLong && live <= vwap15))) structure15m += 8;
  if ((isLong && rsi14 >= 45 && rsi14 <= 72) || (!isLong && rsi14 >= 28 && rsi14 <= 55)) structure15m += 6;
  if ((isLong && macdHist > 0) || (!isLong && macdHist < 0)) structure15m += 6;

  // Breakout, volume and Fibonacci (max 25)
  let breakout = 0;
  const recentVols = bars15m.slice(-21, -1).map((b) => b.volume);
  const avgVol = recentVols.reduce((a, b) => a + b, 0) / Math.max(recentVols.length, 1);
  const latestVol = bars15m[bars15m.length - 1].volume;
  const relVol = avgVol > 0 ? round2(latestVol / avgVol) : 1;
  const prior = bars15m.slice(-6, -1);
  const prevHigh = Math.max(...prior.map((b) => b.high));
  const prevLow = Math.min(...prior.map((b) => b.low));
  if ((isLong && live >= prevHigh) || (!isLong && live <= prevLow)) breakout += 10;
  else if ((isLong && st15Dir === 1) || (!isLong && st15Dir === -1)) breakout += 6;
  if (relVol >= 1.1) breakout += 8;
  else if (relVol >= 0.8) breakout += 4;
  if ((isLong && live >= fib.level618) || (!isLong && live <= fib.level382)) breakout += 7;

  // 5M entry timing (max 15)
  let entry5m = 0;
  if (bars5m.length >= MIN_5M_BARS) {
    const closes5 = [...bars5m.map((b) => b.close), live];
    const e9_5 = emaLast(closes5, 9);
    const e21_5 = emaLast(closes5, 21);
    const last5 = bars5m[bars5m.length - 1];
    if ((isLong && e9_5 > e21_5 && last5.close >= last5.open) || (!isLong && e9_5 < e21_5 && last5.close <= last5.open)) {
      entry5m += 10;
    }
    if (atr14 <= 0 || Math.abs(live - ema21) <= 2.5 * atr14) entry5m += 5;
  }

  // Options PCR (max 10, only when pcr is present: D2)
  let options = 0;
  if (optionsAvailable) {
    const p = pcr as number;
    options = (isLong && p >= 1.0) || (!isLong && p <= 0.95) ? 10 : 4;
  }

  const total = Math.min(100, trend1h + structure15m + breakout + entry5m + options);
  const decision: MtfDecision = total >= threshold ? (isLong ? 'LONG' : 'SHORT') : 'NO_TRADE';
  return {
    decision,
    total,
    maxPossible,
    optionsAvailable,
    points: { trend1h, structure15m, breakout, entry5m, options },
    threshold,
  };
}
