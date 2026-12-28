import { ema, rsi, supertrend, vwap } from '@atp/types';
import { OhlcvBar } from '../indicators';

export type Horizon = 'INTRADAY' | 'SWING' | 'LONG_TERM';

export interface LabSignal {
  stop: number;
  target?: number;
}

export interface LabStrategy {
  id: string;
  name: string;
  horizon: Horizon;
  interval: '15m' | '1d';
  /** Plain-words rules shown to the user. */
  rules: string;
  /** Bars after which an open trade is closed. */
  maxHold: number;
  /** Bars needed before the first signal. */
  warmup: number;
  /**
   * Computes indicators once. `signal(i)` and `exit(i)` may only use bars up to `i`.
   */
  prepare(bars: OhlcvBar[]): { signal(i: number): LabSignal | null; exit?(i: number): boolean };
}

const IST_MS = 330 * 60_000;
const istDay = (iso: string) => Math.floor((Date.parse(iso) + IST_MS) / 86_400_000);
const istMinute = (iso: string) => Math.floor(((Date.parse(iso) + IST_MS) % 86_400_000) / 60_000);

type Series = Array<number | null>;

function sma(values: number[], period: number): Series {
  let sum = 0;
  return values.map((v, i) => {
    sum += v - (i >= period ? values[i - period] : 0);
    return i >= period - 1 ? sum / period : null;
  });
}

function atr(bars: OhlcvBar[], period = 14): Series {
  let value = 0;
  return bars.map((b, i) => {
    const prev = i > 0 ? bars[i - 1].close : b.close;
    const range = Math.max(b.high - b.low, Math.abs(b.high - prev), Math.abs(b.low - prev));
    value = i < period ? value + range / period : (value * (period - 1) + range) / period;
    return i >= period - 1 ? value : null;
  });
}

const highestBefore = (bars: OhlcvBar[], i: number, n: number) => Math.max(...bars.slice(Math.max(0, i - n), i).map((b) => b.high));
const lowestBefore = (bars: OhlcvBar[], i: number, n: number) => Math.min(...bars.slice(Math.max(0, i - n), i).map((b) => b.low));

/** Volume of bar `i` against the average of the 20 before it. */
function volumeRatio(bars: OhlcvBar[], i: number): number {
  const prior = bars.slice(Math.max(0, i - 20), i);
  const mean = prior.reduce((a, b) => a + b.volume, 0) / (prior.length || 1);
  return mean > 0 ? bars[i].volume / mean : 0;
}

/** Intraday entry with a target twice the risk; wide stops are skipped. */
function twoToOne(close: number, stop: number): LabSignal | null {
  const risk = close - stop;
  return risk > close * 0.002 && risk <= close * 0.02 ? { stop, target: close + 2 * risk } : null;
}

/** For each bar, the index of the first bar of its IST day. */
function dayStarts(bars: OhlcvBar[]): number[] {
  let start = 0;
  return bars.map((b, i) => {
    if (i > 0 && istDay(b.openTime) !== istDay(bars[i - 1].openTime)) start = i;
    return start;
  });
}

const openingRange: LabStrategy = {
  id: 'ORB', name: 'Opening Range Breakout', horizon: 'INTRADAY', interval: '15m', maxHold: 30, warmup: 30,
  rules: 'First close above the first 30 minutes\' high before 11:30, on 1.5x volume and above VWAP. Stop at the range low, target 2x risk.',
  prepare(bars) {
    const start = dayStarts(bars);
    const vw = vwap(bars);
    return {
      signal(i) {
        const s = start[i];
        const b = bars[i];
        if (i < s + 2 || istMinute(b.openTime) > 11 * 60 + 15) return null;
        const high = Math.max(bars[s].high, bars[s + 1].high);
        const low = Math.min(bars[s].low, bars[s + 1].low);
        if (b.close <= high || bars.slice(s + 2, i).some((x) => x.close > high)) return null;
        if (volumeRatio(bars, i) < 1.5 || b.close <= (vw[i] ?? Infinity)) return null;
        return twoToOne(b.close, low);
      },
    };
  },
};

const vwapPullback: LabStrategy = {
  id: 'VWAP_PULLBACK', name: 'VWAP Pullback', horizon: 'INTRADAY', interval: '15m', maxHold: 30, warmup: 60,
  rules: 'In an uptrend (EMA20 above EMA50), price dips to VWAP and closes back above it, 10:00-14:00. Stop under the dip, target 2x risk.',
  prepare(bars) {
    const closes = bars.map((b) => b.close);
    const fast = ema(closes, 20);
    const slow = ema(closes, 50);
    const vw = vwap(bars);
    const range = atr(bars);
    return {
      signal(i) {
        const b = bars[i];
        const v = vw[i];
        const minute = istMinute(b.openTime);
        if (v === null || minute < 10 * 60 || minute > 14 * 60) return null;
        if ((fast[i] ?? 0) <= (slow[i] ?? Infinity)) return null;
        if (b.low > v * 1.001 || b.close <= v || b.close <= b.open || bars[i - 1].close <= (vw[i - 1] ?? Infinity)) return null;
        return twoToOne(b.close, b.low - 0.25 * (range[i] ?? 0));
      },
    };
  },
};

const supertrendIntraday: LabStrategy = {
  id: 'SUPERTREND_EMA', name: 'Supertrend + EMA', horizon: 'INTRADAY', interval: '15m', maxHold: 30, warmup: 40,
  rules: 'Supertrend turns up with price above EMA20 and VWAP, before 14:00. Exit when Supertrend turns down.',
  prepare(bars) {
    const st = supertrend(bars);
    const fast = ema(bars.map((b) => b.close), 20);
    const vw = vwap(bars);
    return {
      signal(i) {
        const b = bars[i];
        const now = st[i];
        const before = st[i - 1];
        if (!now?.up || !before || before.up || istMinute(b.openTime) > 14 * 60) return null;
        if (b.close <= (fast[i] ?? Infinity) || b.close <= (vw[i] ?? Infinity)) return null;
        const risk = b.close - now.value;
        return risk > b.close * 0.002 && risk <= b.close * 0.025 ? { stop: now.value } : null;
      },
      exit: (i) => st[i]?.up === false,
    };
  },
};

const cprBreakout: LabStrategy = {
  id: 'CPR_BREAKOUT', name: 'Narrow CPR Breakout', horizon: 'INTRADAY', interval: '15m', maxHold: 30, warmup: 40,
  rules: 'On a day with a narrow Central Pivot Range, first close above it on 1.5x volume, before 13:00. Stop below the range, target 2x risk.',
  prepare(bars) {
    const start = dayStarts(bars);
    return {
      signal(i) {
        const s = start[i];
        if (s === 0 || istMinute(bars[i].openTime) > 13 * 60) return null;
        const previous = bars.slice(start[s - 1], s);
        const high = Math.max(...previous.map((b) => b.high));
        const low = Math.min(...previous.map((b) => b.low));
        const close = previous[previous.length - 1].close;
        const pivot = (high + low + close) / 3;
        const mid = (high + low) / 2;
        const top = Math.max(mid, 2 * pivot - mid);
        const bottom = Math.min(mid, 2 * pivot - mid);
        if ((top - bottom) / pivot > 0.003) return null;
        const b = bars[i];
        if (b.close <= top || bars.slice(s, i).some((x) => x.close > top) || volumeRatio(bars, i) < 1.5) return null;
        return twoToOne(b.close, bottom);
      },
    };
  },
};

const emaPullback: LabStrategy = {
  id: 'EMA_PULLBACK', name: '20-EMA Pullback', horizon: 'SWING', interval: '1d', maxHold: 15, warmup: 200,
  rules: 'Uptrend (EMA20 above EMA50, price above 200-day average) dips to EMA20 and closes green above it. Stop under the dip, target 2x risk.',
  prepare(bars) {
    const closes = bars.map((b) => b.close);
    const fast = ema(closes, 20);
    const slow = ema(closes, 50);
    const long = sma(closes, 200);
    const range = atr(bars);
    return {
      signal(i) {
        const b = bars[i];
        const f = fast[i];
        if (f === null || (slow[i] ?? Infinity) >= f || (long[i] ?? Infinity) >= b.close) return null;
        if (b.low > f || b.close <= f || b.close <= b.open) return null;
        const stop = lowestBefore(bars, i + 1, 3) - 0.5 * (range[i] ?? 0);
        return { stop, target: b.close + 2 * (b.close - stop) };
      },
    };
  },
};

const rsiDip: LabStrategy = {
  id: 'RSI2_DIP', name: 'RSI(2) Dip Buy', horizon: 'SWING', interval: '1d', maxHold: 10, warmup: 200,
  rules: 'Stock above its 200-day average with 2-day RSI under 10. Sell on the first close above the 5-day average. Wide stop of 3x ATR.',
  prepare(bars) {
    const closes = bars.map((b) => b.close);
    const short = rsi(closes, 2);
    const exitLine = sma(closes, 5);
    const long = sma(closes, 200);
    const range = atr(bars);
    return {
      signal(i) {
        const b = bars[i];
        if ((long[i] ?? Infinity) >= b.close || (short[i] ?? 100) >= 10) return null;
        return { stop: b.close - 3 * (range[i] ?? 0) };
      },
      exit: (i) => bars[i].close > (exitLine[i] ?? Infinity),
    };
  },
};

const donchian: LabStrategy = {
  id: 'DONCHIAN_20', name: '20-Day Breakout', horizon: 'SWING', interval: '1d', maxHold: 60, warmup: 200,
  rules: 'Close above the 20-day high on 1.5x volume, above the 200-day average. Stop 2x ATR; exit on a close under the 10-day low.',
  prepare(bars) {
    const long = sma(bars.map((b) => b.close), 200);
    const range = atr(bars);
    return {
      signal(i) {
        const b = bars[i];
        if ((long[i] ?? Infinity) >= b.close || b.close <= highestBefore(bars, i, 20) || volumeRatio(bars, i) < 1.5) return null;
        return { stop: b.close - 2 * (range[i] ?? 0) };
      },
      exit: (i) => bars[i].close < lowestBefore(bars, i, 10),
    };
  },
};

const yearHigh: LabStrategy = {
  id: 'HIGH_52W', name: '52-Week High Breakout', horizon: 'LONG_TERM', interval: '1d', maxHold: 250, warmup: 250,
  rules: 'Close above the highest price of the past year on 1.5x volume. Stop 3x ATR; hold until a close under the 50-day average.',
  prepare(bars) {
    const trail = sma(bars.map((b) => b.close), 50);
    const range = atr(bars);
    return {
      signal(i) {
        const b = bars[i];
        if (b.close <= highestBefore(bars, i, 250) || volumeRatio(bars, i) < 1.5) return null;
        return { stop: b.close - 3 * (range[i] ?? 0) };
      },
      exit: (i) => bars[i].close < (trail[i] ?? 0),
    };
  },
};

const goldenCross: LabStrategy = {
  id: 'GOLDEN_CROSS', name: 'Golden Cross', horizon: 'LONG_TERM', interval: '1d', maxHold: 500, warmup: 201,
  rules: '50-day average crosses above the 200-day average. Stop 4x ATR; hold until it crosses back.',
  prepare(bars) {
    const closes = bars.map((b) => b.close);
    const mid = sma(closes, 50);
    const long = sma(closes, 200);
    const range = atr(bars);
    const above = (i: number) => mid[i] !== null && long[i] !== null && mid[i]! > long[i]!;
    return {
      signal(i) {
        if (!above(i) || above(i - 1) || long[i - 1] === null) return null;
        return { stop: bars[i].close - 4 * (range[i] ?? 0) };
      },
      exit: (i) => long[i] !== null && !above(i),
    };
  },
};

const momentum: LabStrategy = {
  id: 'MOMENTUM_6M', name: '6-Month Momentum', horizon: 'LONG_TERM', interval: '1d', maxHold: 250, warmup: 200,
  rules: 'At the start of a month, buy stocks up over 25% in six months and above their 50-day average. Stop 3x ATR; exit under the 100-day average.',
  prepare(bars) {
    const closes = bars.map((b) => b.close);
    const mid = sma(closes, 50);
    const trail = sma(closes, 100);
    const range = atr(bars);
    return {
      signal(i) {
        const b = bars[i];
        if (b.openTime.slice(0, 7) === bars[i - 1].openTime.slice(0, 7)) return null;
        if (b.close < closes[i - 126] * 1.25 || b.close <= (mid[i] ?? Infinity)) return null;
        return { stop: b.close - 3 * (range[i] ?? 0) };
      },
      exit: (i) => bars[i].close < (trail[i] ?? 0),
    };
  },
};

export const LAB_STRATEGIES: LabStrategy[] = [
  openingRange, vwapPullback, supertrendIntraday, cprBreakout,
  emaPullback, rsiDip, donchian,
  yearHigh, goldenCross, momentum,
];
