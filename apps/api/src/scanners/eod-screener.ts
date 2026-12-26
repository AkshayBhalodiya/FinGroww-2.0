import { ProviderCandle } from '../market-data/market-data.provider';
import { flagSuspectedSplits } from '../market-data/split-detector';
import { computeRelativeVolume } from '../strategy/indicators';

export const YEAR_BARS = 252;
/** Breakout level: highest high of the prior 19 bars (the last bar is excluded from the level). */
const BREAKOUT_WINDOW = 20;
/** Volume average: the 19 bars before the last bar. */
const VOLUME_LOOKBACK = 19;

export interface EodRow {
  symbol: string;
  close: number;
  changePercent: number;
  high52: number | null;
  low52: number | null;
  breakoutLevel: number | null;
  volumeRatio: number | null;
  /** Always false: a symbol with a suspected split is skipped, not shown with a warning. */
  splitWarning: false;
  historyReason?: 'INSUFFICIENT_HISTORY';
}

export interface EodSkip {
  skipped: true;
  reason: 'INSUFFICIENT_HISTORY' | 'SPLIT_SUSPECTED';
}

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** Computes one screener row from stored daily bars (ascending). Pure. */
export function computeRow(symbol: string, bars: ProviderCandle[]): EodRow | EodSkip {
  if (bars.length < 2) return { skipped: true, reason: 'INSUFFICIENT_HISTORY' };
  if (flagSuspectedSplits(bars).length > 0) return { skipped: true, reason: 'SPLIT_SUSPECTED' };

  const last = bars[bars.length - 1];
  const prev = bars[bars.length - 2];
  const hasYear = bars.length >= YEAR_BARS;
  const yearBars = bars.slice(-YEAR_BARS);
  const breakoutWindow = bars.slice(-BREAKOUT_WINDOW, -1);

  return {
    symbol: symbol.toUpperCase(),
    close: last.close,
    changePercent: round2(((last.close - prev.close) / prev.close) * 100),
    high52: hasYear ? round2(Math.max(...yearBars.map((b) => b.high))) : null,
    low52: hasYear ? round2(Math.min(...yearBars.map((b) => b.low))) : null,
    breakoutLevel: breakoutWindow.length === BREAKOUT_WINDOW - 1 ? round2(Math.max(...breakoutWindow.map((b) => b.high))) : null,
    volumeRatio: computeRelativeVolume(bars.map((b) => b.volume), VOLUME_LOOKBACK),
    splitWarning: false,
    ...(hasYear ? {} : { historyReason: 'INSUFFICIENT_HISTORY' as const }),
  };
}
