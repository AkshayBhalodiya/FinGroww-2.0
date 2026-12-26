/**
 * Master Confluence Oscillator (G1), ported from FinGroww's HTML `buildSetup`/`analyzeSeries`
 * and its helpers `supertrendPack`, `adxPack`, `rsiWilder`, `vwapSession`, `emaLast`, `sma`.
 *
 * Six components from the plan, weighted as FinGroww weights them (3 for trend, 2 for the rest),
 * summed as long minus short points over FinGroww's 30-point scale, then mapped to -100..+100
 * the way `drawSubChart` does: (clamp(round(50 + net * 50/30), 0, 100) - 50) * 2.
 * Breakout, momentum, MACD, pivots, Bollinger, PCR, volume profile, ORB and sweep are NOT included.
 * Uses only closed bars.
 */
import { OhlcvBar } from './indicators';
import { computeSessionVwap } from './indicators-extended';

export interface ConfluenceComponents {
  supertrend: number;
  vwap: number;
  ema: number;
  rsi: number;
  adx: number;
  volume: number;
}

export interface ConfluenceResult {
  score: number;
  components: ConfluenceComponents;
}

const MAX_POINTS = 30;

function clamp(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, n));
}

function sum(values: number[]): number {
  return values.reduce((a, b) => a + b, 0);
}

/** FinGroww `sma`: when fewer than n values it returns the last value (not an average). */
function smaLast(values: number[], n: number): number {
  if (values.length < n) return values[values.length - 1] || 0;
  return sum(values.slice(-n)) / n;
}

/** FinGroww `emaLast`: seeded with the first value, unrounded. */
function emaLast(values: number[], n: number): number {
  if (values.length === 0) return 0;
  const k = 2 / (n + 1);
  let e = values[0];
  for (let i = 1; i < values.length; i++) e = values[i] * k + e * (1 - k);
  return e;
}

/** FinGroww `rsiWilder`: 50 during warm-up, unrounded. */
function rsiWilder(closes: number[], n = 14): number {
  if (closes.length < n + 1) return 50;
  let avgG = 0;
  let avgL = 0;
  for (let i = 1; i <= n; i++) {
    const d = closes[i] - closes[i - 1];
    if (d >= 0) avgG += d;
    else avgL -= d;
  }
  avgG /= n;
  avgL /= n;
  for (let i = n + 1; i < closes.length; i++) {
    const d = closes[i] - closes[i - 1];
    avgG = (avgG * (n - 1) + (d > 0 ? d : 0)) / n;
    avgL = (avgL * (n - 1) + (d < 0 ? -d : 0)) / n;
  }
  if (avgL === 0) return avgG === 0 ? 50 : 100;
  return 100 - 100 / (1 + avgG / avgL);
}

/** FinGroww `adxPack`: returns fixed defaults during warm-up. */
function adxPack(bars: OhlcvBar[], n = 14): { adx: number; plusDI: number; minusDI: number } {
  if (bars.length < n + 2) return { adx: 20, plusDI: 25, minusDI: 25 };
  const tr: number[] = [];
  const pdm: number[] = [];
  const mdm: number[] = [];
  for (let i = 1; i < bars.length; i++) {
    const c = bars[i];
    const p = bars[i - 1];
    tr.push(Math.max(c.high - c.low, Math.abs(c.high - p.close), Math.abs(c.low - p.close)));
    const up = c.high - p.high;
    const dn = p.low - c.low;
    pdm.push(up > dn && up > 0 ? up : 0);
    mdm.push(dn > up && dn > 0 ? dn : 0);
  }
  let sTR = sum(tr.slice(0, n));
  let sP = sum(pdm.slice(0, n));
  let sM = sum(mdm.slice(0, n));
  const dx: number[] = [];
  let pdi = 100 * (sP / Math.max(sTR, 1e-9));
  let mdi = 100 * (sM / Math.max(sTR, 1e-9));
  dx.push((100 * Math.abs(pdi - mdi)) / Math.max(pdi + mdi, 1e-9));
  for (let i = n; i < tr.length; i++) {
    sTR = sTR - sTR / n + tr[i];
    sP = sP - sP / n + pdm[i];
    sM = sM - sM / n + mdm[i];
    const trv = Math.max(sTR, 1e-9);
    pdi = 100 * (sP / trv);
    mdi = 100 * (sM / trv);
    dx.push((100 * Math.abs(pdi - mdi)) / Math.max(pdi + mdi, 1e-9));
  }
  const k = Math.min(n, dx.length);
  let adx = sum(dx.slice(0, k)) / k;
  for (let i = n; i < dx.length; i++) adx = (adx * (n - 1) + dx[i]) / n;
  return { adx, plusDI: pdi, minusDI: mdi };
}

/** FinGroww `supertrendPack` (rolling Wilder ATR, period 10, multiplier 3): returns the direction. */
function supertrendDir(bars: OhlcvBar[], period = 10, multiplier = 3): 1 | -1 {
  if (bars.length < period + 1) return 1;
  const tr: number[] = [];
  for (let i = 1; i < bars.length; i++) {
    const b = bars[i];
    const pc = bars[i - 1].close;
    tr.push(Math.max(b.high - b.low, Math.abs(b.high - pc), Math.abs(b.low - pc)));
  }
  const atrArr: number[] = [];
  let currentAtr = sum(tr.slice(0, period)) / period;
  for (let i = 0; i < period; i++) atrArr.push(currentAtr);
  for (let i = period; i < tr.length; i++) {
    currentAtr = (currentAtr * (period - 1) + tr[i]) / period;
    atrArr.push(currentAtr);
  }
  let upper = 0;
  let lower = 0;
  let dir: 1 | -1 = 1;
  for (let i = 0; i < bars.length; i++) {
    const bar = bars[i];
    if (i === 0) {
      const hl2 = (bar.high + bar.low) / 2;
      upper = hl2 + multiplier * atrArr[0];
      lower = hl2 - multiplier * atrArr[0];
      dir = 1;
      continue;
    }
    const prevC = bars[i - 1].close;
    const atrVal = atrArr[i - 1] || currentAtr;
    const hl2 = (bar.high + bar.low) / 2;
    const basicUpper = hl2 + multiplier * atrVal;
    const basicLower = hl2 - multiplier * atrVal;
    const finalUpper = basicUpper < upper || prevC > upper ? basicUpper : upper;
    const finalLower = basicLower > lower || prevC < lower ? basicLower : lower;
    let cur: 1 | -1 = dir;
    if (dir === 1) {
      if (bar.close < finalLower) cur = -1;
    } else if (bar.close > finalUpper) {
      cur = 1;
    }
    upper = finalUpper;
    lower = finalLower;
    dir = cur;
  }
  return dir;
}

function candleBias(bar: OhlcvBar): number {
  return (bar.close - bar.open) / Math.max(bar.high - bar.low, 1e-9);
}

const ZERO: ConfluenceComponents = { supertrend: 0, vwap: 0, ema: 0, rsi: 0, adx: 0, volume: 0 };

export function computeConfluence(input: OhlcvBar[]): ConfluenceResult {
  const bars = input.filter((b) => b.isClosed !== false);
  if (bars.length === 0) return { score: 0, components: { ...ZERO } };

  const closes = bars.map((b) => b.close);
  const last = bars[bars.length - 1];
  const prev = bars.length > 1 ? bars[bars.length - 2] : undefined;
  const p = last.close;

  const r = rsiWilder(closes);
  const ad = adxPack(bars);
  const stDir = supertrendDir(bars);
  const e9 = emaLast(closes, 9);
  const e21 = emaLast(closes, 21);
  const e50 = emaLast(closes, 50);
  const vavg = smaLast(bars.map((b) => b.volume), 20);
  const sessionVwap = computeSessionVwap(bars)[bars.length - 1];
  const vwap = Number.isNaN(sessionVwap) ? p : sessionVwap;

  const volOk = last.volume >= vavg * 0.8;
  const prevClose = prev ? prev.close : last.close;
  const bullBar = candleBias(last) > -0.05 && last.close >= prevClose;
  const bearBar = candleBias(last) < 0.05 && last.close <= prevClose;
  const trendUp = e9 >= e21 && e21 >= e50;
  const trendDn = e9 <= e21 && e21 <= e50;
  const adxOk = ad.adx >= 16;
  const diUp = ad.plusDI > ad.minusDI;
  const diDn = ad.minusDI > ad.plusDI;

  const components: ConfluenceComponents = {
    supertrend: (stDir === 1 ? 3 : 0) - (stDir === -1 ? 3 : 0),
    vwap: p >= vwap ? 2 : -2,
    ema: (trendUp ? 3 : 0) - (trendDn ? 3 : 0) + (p >= e21 ? 2 : 0) - (p <= e21 ? 2 : 0),
    rsi: (r >= 40 && r <= 68 ? 2 : 0) - (r >= 32 && r <= 60 ? 2 : 0),
    adx: (diUp && adxOk ? 2 : 0) - (diDn && adxOk ? 2 : 0),
    volume: (volOk && bullBar ? 2 : 0) - (volOk && bearBar ? 2 : 0),
  };
  const net = sum(Object.values(components));
  const score = clamp(Math.round(50 + net * (50 / MAX_POINTS)), 0, 100);
  return { score: (score - 50) * 2, components };
}
