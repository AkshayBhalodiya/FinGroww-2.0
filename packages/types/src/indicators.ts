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

/** MACD 12/26 with a 9-bar signal line. */
export function macd(closes: number[]): { line: Array<number | null>; signal: Array<number | null>; histogram: Array<number | null> } {
  const fast = ema(closes, 12);
  const slow = ema(closes, 26);
  const line = closes.map((_, i) => (fast[i] === null || slow[i] === null ? null : fast[i]! - slow[i]!));
  const first = line.findIndex((v) => v !== null);
  const smoothed = first < 0 ? [] : ema(line.slice(first) as number[], 9);
  const signal = line.map((_, i) => (first < 0 || i < first ? null : smoothed[i - first]));
  return { line, signal, histogram: line.map((v, i) => (v === null || signal[i] === null ? null : v - signal[i]!)) };
}

export interface ChartReading {
  name: 'Trend' | 'VWAP' | 'Structure' | 'Momentum';
  /** -100 (bearish) to 100 (bullish). */
  score: number;
  note: string;
}

export interface ChartReadings {
  readings: ChartReading[];
  score: number;
  bias: 'BULL' | 'BEAR' | 'NEUTRAL';
  /** Readings leaning the same way as the bias. */
  agree: number;
  /** The last 14 bars' average true range, and how it compares with that of all the bars given. Not scored. */
  volatility: { atr: number; atrPct: number; level: 'QUIET' | 'NORMAL' | 'WIDE' };
  stop: number | null;
  target: number | null;
}

const clamp = (n: number) => Math.max(-100, Math.min(100, Math.round(n)));
const cents = (n: number) => Math.round(n * 100) / 100;

/** What the newest bar says on four counts. A description of the bars shown, not a forecast. */
export function chartReadings(bars: IndicatorBar[]): ChartReadings | null {
  if (bars.length < 35) return null;
  const closes = bars.map((b) => b.close);
  const end = bars.length - 1;
  const last = closes[end];
  const trueRanges = bars.slice(1).map((b, i) => Math.max(b.high - b.low, Math.abs(b.high - closes[i]), Math.abs(b.low - closes[i])));
  const mean = (values: number[]) => values.reduce((total, v) => total + v, 0) / values.length;
  const range = mean(trueRanges.slice(-14));
  const usual = mean(trueRanges);
  const against = usual > 0 ? range / usual : 1;

  const fast = ema(closes, 9)[end]!;
  const slow = ema(closes, 21)[end]!;
  const lean = Math.sign(fast - slow);
  const readings: ChartReading[] = [{
    name: 'Trend',
    score: lean * ((last - fast) * lean > 0 ? 100 : 50),
    note: lean === 0 ? 'EMA 9 and 21 are level' : `EMA 9 ${lean > 0 ? 'above' : 'below'} EMA 21`,
  }];

  const intraday = Date.parse(bars[1].openTime) - Date.parse(bars[0].openTime) < 20 * 3_600_000;
  const anchor = intraday ? vwap(bars)[end] : null;
  if (anchor !== null && range > 0) {
    const away = (last - anchor) / range;
    readings.push({
      name: 'VWAP',
      score: Math.sign(away) * 60,
      note: `${away >= 0 ? 'Above' : 'Below'} VWAP by ${Math.abs(away).toFixed(1)} ATR${Math.abs(away) > 2 ? ', stretched' : ''}`,
    });
  }

  const window = bars.slice(-20);
  const high = Math.max(...window.map((b) => b.high));
  const low = Math.min(...window.map((b) => b.low));
  const position = high > low ? (last - low) / (high - low) : 0.5;
  readings.push({ name: 'Structure', score: clamp((position - 0.5) * 200), note: `${Math.round(position * 100)}% up the last 20 bars' range` });

  const strength = rsi(closes)[end]!;
  const histogram = macd(closes).histogram[end] ?? 0;
  const push = Math.abs(histogram) < 1e-9 ? 0 : Math.sign(histogram);
  readings.push({
    name: 'Momentum',
    score: clamp((strength - 50) * 1.5 + push * 25),
    note: `RSI ${Math.round(strength)}${strength >= 70 ? ' (overbought)' : strength <= 30 ? ' (oversold)' : ''}`,
  });

  const score = Math.round(readings.reduce((total, r) => total + r.score, 0) / readings.length);
  const bias = score >= 20 ? 'BULL' : score <= -20 ? 'BEAR' : 'NEUTRAL';
  const side = bias === 'BULL' ? 1 : bias === 'BEAR' ? -1 : 0;
  return {
    readings,
    score,
    bias,
    agree: side === 0 ? 0 : readings.filter((r) => Math.sign(r.score) === side).length,
    volatility: { atr: cents(range), atrPct: cents((range / last) * 100), level: against < 0.75 ? 'QUIET' : against > 1.25 ? 'WIDE' : 'NORMAL' },
    stop: side === 0 ? null : cents(last - side * 1.5 * range),
    target: side === 0 ? null : cents(last + side * 3 * range),
  };
}

export interface SessionLevels {
  prevDayHigh: number | null;
  prevDayLow: number | null;
  /** The first 15 minutes (09:15 to 09:30 IST) of the latest day in the bars. */
  openingHigh: number | null;
  openingLow: number | null;
}

/** Levels read from intraday bars, oldest first. A level the bars cannot tell is null. */
export function sessionLevels(bars: Array<{ openTime: string; high: number; low: number }>): SessionLevels {
  const ist = bars.map((b) => {
    const clock = new Date(Date.parse(b.openTime) + 5.5 * 3_600_000).toISOString();
    return { day: clock.slice(0, 10), time: clock.slice(11, 16), high: b.high, low: b.low };
  });
  const days = [...new Set(ist.map((b) => b.day))];
  const today = days[days.length - 1];
  const before = ist.filter((b) => b.day === days[days.length - 2]);
  const opening = ist.filter((b) => b.day === today && b.time >= '09:15' && b.time < '09:30');
  const high = (list: typeof ist) => (list.length ? Math.max(...list.map((b) => b.high)) : null);
  const low = (list: typeof ist) => (list.length ? Math.min(...list.map((b) => b.low)) : null);
  return { prevDayHigh: high(before), prevDayLow: low(before), openingHigh: high(opening), openingLow: low(opening) };
}

export interface TradePlan {
  side: 'BUY' | 'SELL';
  entry: number;
  stop: number;
  /** 1.5, 2.5 and 3.5 times the risk. */
  targets: number[];
}

/** A stop below the entry is a buy plan and one above it a sell plan. */
export function tradePlan(entry: number, stop: number): TradePlan | null {
  const risk = entry - stop;
  const targets = [1.5, 2.5, 3.5].map((times) => Math.round((entry + times * risk) * 100) / 100);
  if (!risk || targets.some((t) => t <= 0)) return null;
  return { side: risk > 0 ? 'BUY' : 'SELL', entry, stop, targets };
}
