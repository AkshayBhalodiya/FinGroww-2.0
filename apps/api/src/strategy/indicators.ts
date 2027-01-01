export interface OhlcvBar {
  openTime: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  isClosed?: boolean;
}

export function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * Computes the latest Exponential Moving Average (EMA) for `period`.
 * Returns `null` during warm-up when `closes.length < period`.
 */
export function computeEma(closes: number[], period: number): number | null {
  if (period <= 0 || closes.length < period) return null;
  const k = 2 / (period + 1);
  let ema = closes.slice(0, period).reduce((acc, v) => acc + v, 0) / period;
  for (let i = period; i < closes.length; i++) {
    ema = closes[i] * k + ema * (1 - k);
  }
  return round2(ema);
}

/**
 * Computes session VWAP across provided bars. Returns `null` when volume sum is zero.
 */
export function computeVwap(bars: OhlcvBar[]): number | null {
  if (bars.length === 0) return null;
  let pvSum = 0;
  let volSum = 0;
  for (const bar of bars) {
    const typicalPrice = (bar.high + bar.low + bar.close) / 3;
    pvSum += typicalPrice * bar.volume;
    volSum += bar.volume;
  }
  if (volSum <= 0) return null;
  return round2(pvSum / volSum);
}

/**
 * Computes Average True Range (ATR) over `period`.
 * Returns `null` during warm-up when `bars.length < period + 1`.
 */
export function computeAtr(bars: Array<Pick<OhlcvBar, 'high' | 'low' | 'close'>>, period = 14): number | null {
  if (period <= 0 || bars.length < period + 1) return null;
  const trs: number[] = [];
  for (let i = 1; i < bars.length; i++) {
    const curr = bars[i];
    const prevClose = bars[i - 1].close;
    const tr = Math.max(
      curr.high - curr.low,
      Math.abs(curr.high - prevClose),
      Math.abs(curr.low - prevClose),
    );
    trs.push(tr);
  }
  let atr = trs.slice(0, period).reduce((a, b) => a + b, 0) / period;
  for (let i = period; i < trs.length; i++) {
    atr = (atr * (period - 1) + trs[i]) / period;
  }
  return round2(atr);
}

/**
 * Computes relative volume of the latest bar against the mean of the prior `lookback` bars.
 * Strictly excludes the current bar from the baseline. Returns `null` if lookback is incomplete.
 */
export function computeRelativeVolume(volumes: number[], lookback = 20): number | null {
  if (lookback <= 0 || volumes.length < lookback + 1) return null;
  const currentVol = volumes[volumes.length - 1];
  const prior = volumes.slice(volumes.length - 1 - lookback, volumes.length - 1);
  const meanPrior = prior.reduce((a, b) => a + b, 0) / lookback;
  if (meanPrior <= 0) return null;
  return round2(currentVol / meanPrior);
}
