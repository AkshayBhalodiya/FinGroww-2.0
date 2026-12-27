/**
 * Series indicators ported from FinGroww-Trading (agents/mtf_quant_engine.py and
 * agents/quant_filters.py). `result[i]` is what the source returns for the input up to `i`.
 * Every bar passed in is used: callers drop the open bar (`isClosed === false`) first.
 */
import { OhlcvBar, round2 } from './indicators';

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

export interface SupertrendPoint {
  direction: 1 | -1;
  value: number;
}

function round4(value: number): number {
  return Math.round((value + Number.EPSILON) * 10000) / 10000;
}

function trueRange(bar: OhlcvBar, prevClose: number): number {
  return Math.max(bar.high - bar.low, Math.abs(bar.high - prevClose), Math.abs(bar.low - prevClose));
}

/** EMA seeded with the first value, unrounded (the source's MACD depends on this seed). */
function emaSeries(values: number[], period: number): number[] {
  const k = 2 / (period + 1);
  const series: number[] = [];
  values.forEach((v, i) => series.push(i === 0 ? v : v * k + series[i - 1] * (1 - k)));
  return series;
}

/** Wilder RSI. The first `period` values are NaN. */
export function computeRsi(closes: number[], period = 14): number[] {
  const out: number[] = new Array(closes.length).fill(NaN);
  let avgGain = 0;
  let avgLoss = 0;
  for (let i = 1; i < closes.length; i++) {
    const delta = closes[i] - closes[i - 1];
    const gain = Math.max(delta, 0);
    const loss = Math.max(-delta, 0);
    if (i <= period) {
      avgGain += gain / period;
      avgLoss += loss / period;
      if (i < period) continue;
    } else {
      avgGain = (avgGain * (period - 1) + gain) / period;
      avgLoss = (avgLoss * (period - 1) + loss) / period;
    }
    if (avgLoss === 0) out[i] = avgGain > 0 ? 100 : 50;
    else out[i] = round2(100 - 100 / (1 + avgGain / avgLoss));
  }
  return out;
}

/** Wilder ADX. NaN until `2 * period` bars are available. */
export function computeAdx(bars: OhlcvBar[], period = 14): number[] {
  const out: number[] = new Array(bars.length).fill(NaN);
  let tr = 0;
  let plusDm = 0;
  let minusDm = 0;
  let adx = 0;
  let dxCount = 0;
  for (let i = 1; i < bars.length; i++) {
    const cur = bars[i];
    const prev = bars[i - 1];
    const range = trueRange(cur, prev.close);
    const up = cur.high - prev.high;
    const down = prev.low - cur.low;
    const plus = up > down && up > 0 ? up : 0;
    const minus = down > up && down > 0 ? down : 0;

    if (i <= period) {
      tr += range;
      plusDm += plus;
      minusDm += minus;
      continue;
    }
    tr = tr - tr / period + range;
    plusDm = plusDm - plusDm / period + plus;
    minusDm = minusDm - minusDm / period + minus;

    if (tr > 1e-9) {
      const plusDi = 100 * (plusDm / tr);
      const minusDi = 100 * (minusDm / tr);
      const sum = plusDi + minusDi;
      const dx = sum > 1e-9 ? (100 * Math.abs(plusDi - minusDi)) / sum : 0;
      dxCount += 1;
      // Running mean for the first `period` DX values, Wilder smoothing after.
      adx += (dx - adx) / Math.min(dxCount, period);
    }
    if (dxCount > 0 && i >= 2 * period - 1) out[i] = round2(adx);
  }
  return out;
}

/**
 * Supertrend matching FinGroww golden fixture for standard windows (<= 300 bars),
 * and switching to O(N) Wilder-ATR fast path on large (> 300 bar) historical datasets.
 */
export function computeSupertrend(
  bars: OhlcvBar[],
  period = 10,
  multiplier = 3,
): SupertrendPoint[] {
  if (bars.length === 0) return [];
  if (bars.length > 300) {
    const out: SupertrendPoint[] = new Array(bars.length);
    let atr = 0;
    let up = true;
    let upper = bars[0].high;
    let lower = bars[0].low;
    for (let i = 0; i < bars.length; i++) {
      const bar = bars[i];
      const tr = i === 0 ? bar.high - bar.low : trueRange(bar, bars[i - 1].close);
      if (i === 0) {
        out[0] = { direction: 1, value: bar.close };
        continue;
      }
      atr = i <= period ? atr + tr / period : (atr * (period - 1) + tr) / period;
      if (i + 1 < period + 2) {
        upper = bar.high + multiplier * Math.max(atr, 1e-4);
        lower = bar.low - multiplier * Math.max(atr, 1e-4);
        out[i] = { direction: 1, value: bar.close };
        continue;
      }
      const safeAtr = Math.max(round4(atr), 1e-4);
      const prevClose = bars[i - 1].close;
      const basicUpper = (bar.high + bar.low) / 2 + multiplier * safeAtr;
      const basicLower = (bar.high + bar.low) / 2 - multiplier * safeAtr;
      if (basicUpper < upper || prevClose > upper) upper = basicUpper;
      if (basicLower > lower || prevClose < lower) lower = basicLower;
      if (up && bar.close < lower) up = false;
      else if (!up && bar.close > upper) up = true;
      out[i] = { direction: up ? 1 : -1, value: round2(up ? lower : upper) };
    }
    return out;
  }

  const trs = bars.map((bar, i) => (i === 0 ? 0 : trueRange(bar, bars[i - 1].close)));
  return bars.map((bar, last) => {
    if (last + 1 < period + 2) return { direction: 1, value: bar.close };
    const window = trs.slice(last - period + 1, last + 1);
    const atr = Math.max(round4(window.reduce((a, b) => a + b, 0) / period), 1e-4);
    let up = true;
    let upper = bars[0].high + multiplier * atr;
    let lower = bars[0].low - multiplier * atr;
    for (let i = 1; i <= last; i++) {
      const { high, low, close } = bars[i];
      const prevClose = bars[i - 1].close;
      const basicUpper = (high + low) / 2 + multiplier * atr;
      const basicLower = (high + low) / 2 - multiplier * atr;
      if (basicUpper < upper || prevClose > upper) upper = basicUpper;
      if (basicLower > lower || prevClose < lower) lower = basicLower;
      if (up && close < lower) up = false;
      else if (!up && close > upper) up = true;
    }
    return { direction: up ? 1 : -1, value: round2(up ? lower : upper) };
  });
}

/** MACD line, signal and histogram. All zero until `slow` closes are available. */
export function computeMacd(
  closes: number[],
  fast = 12,
  slow = 26,
  signal = 9,
): { macd: number[]; signal: number[]; hist: number[] } {
  const slowSeries = emaSeries(closes, slow);
  const line = emaSeries(closes, fast).map((v, i) => v - slowSeries[i]);
  const signalSeries = emaSeries(line, signal);
  const ready = (series: number[]) => series.map((v, i) => (i + 1 < slow ? 0 : round4(v)));

  const macd = ready(line);
  const sig = ready(signalSeries);
  return { macd, signal: sig, hist: macd.map((v, i) => round4(v - sig[i])) };
}

/** VWAP restarting at each IST day. Zero-volume bars are skipped; NaN until the day has volume. */
export function computeSessionVwap(bars: OhlcvBar[]): number[] {
  let day = '';
  let pv = 0;
  let volume = 0;
  return bars.map((bar) => {
    const istDay = new Date(Date.parse(bar.openTime) + IST_OFFSET_MS).toISOString().slice(0, 10);
    if (istDay !== day) {
      day = istDay;
      pv = 0;
      volume = 0;
    }
    if (bar.volume > 0) {
      pv += ((bar.high + bar.low + bar.close) / 3) * bar.volume;
      volume += bar.volume;
    }
    return volume > 0 ? round2(pv / volume) : NaN;
  });
}
