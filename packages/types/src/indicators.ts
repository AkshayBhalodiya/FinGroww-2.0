/** Chart indicators. Each returns one value per bar, null until there is enough history. */

export interface IndicatorBar {
  openTime: string;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export function ema(values: number[], period: number): Array<number | null> {
  const k = 2 / (period + 1);
  let previous: number | null = null;
  return values.map((value, i) => {
    if (i < period - 1) return null;
    previous = previous === null
      ? values.slice(0, period).reduce((a, b) => a + b, 0) / period
      : value * k + previous * (1 - k);
    return previous;
  });
}

/** Wilder's RSI. */
export function rsi(closes: number[], period = 14): Array<number | null> {
  let gain = 0;
  let loss = 0;
  return closes.map((close, i) => {
    if (i === 0) return null;
    const change = close - closes[i - 1];
    const up = Math.max(change, 0);
    const down = Math.max(-change, 0);
    if (i <= period) {
      gain += up / period;
      loss += down / period;
      if (i < period) return null;
    } else {
      gain = (gain * (period - 1) + up) / period;
      loss = (loss * (period - 1) + down) / period;
    }
    if (loss === 0) return gain === 0 ? 50 : 100;
    return 100 - 100 / (1 + gain / loss);
  });
}

const istDay = (iso: string) => Math.floor((Date.parse(iso) + 330 * 60_000) / 86_400_000);

/** Session VWAP: restarts each IST day, so it is meaningful on intraday bars only. */
export function vwap(bars: IndicatorBar[]): Array<number | null> {
  let day = Number.NaN;
  let value = 0;
  let volume = 0;
  return bars.map((bar) => {
    if (istDay(bar.openTime) !== day) {
      day = istDay(bar.openTime);
      value = 0;
      volume = 0;
    }
    value += ((bar.high + bar.low + bar.close) / 3) * bar.volume;
    volume += bar.volume;
    return volume > 0 ? value / volume : null;
  });
}

export function supertrend(bars: IndicatorBar[], period = 10, multiplier = 3): Array<{ value: number; up: boolean } | null> {
  let atr = 0;
  let upper = 0;
  let lower = 0;
  let up = true;
  return bars.map((bar, i) => {
    const previousClose = i > 0 ? bars[i - 1].close : bar.close;
    const range = Math.max(bar.high - bar.low, Math.abs(bar.high - previousClose), Math.abs(bar.low - previousClose));
    if (i < period) {
      atr += range / period;
      if (i < period - 1) return null;
    } else {
      atr = (atr * (period - 1) + range) / period;
    }
    const middle = (bar.high + bar.low) / 2;
    const basicUpper = middle + multiplier * atr;
    const basicLower = middle - multiplier * atr;
    const first = i === period - 1;
    // A band only tightens until price closes through it.
    upper = first || basicUpper < upper || previousClose > upper ? basicUpper : upper;
    lower = first || basicLower > lower || previousClose < lower ? basicLower : lower;
    if (first) up = bar.close >= middle;
    else if (up && bar.close < lower) up = false;
    else if (!up && bar.close > upper) up = true;
    return { value: up ? lower : upper, up };
  });
}
