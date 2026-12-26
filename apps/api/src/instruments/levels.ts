import { ProviderCandle } from '../market-data/market-data.provider';

export const LEVEL_WINDOW = 20;

export interface DailyLevels {
  pivot: number;
  support1: number;
  support2: number;
  resistance1: number;
  resistance2: number;
  window: typeof LEVEL_WINDOW;
  freshness: 'HISTORICAL';
}

export type LevelsResult = DailyLevels | { available: false; reason: 'INSUFFICIENT_HISTORY' };

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** Classic pivots over the last 20 daily bars: P = (H + L + C) / 3 with H, L the window high and low. Pure. */
export function computeLevels(bars: ProviderCandle[]): LevelsResult {
  if (bars.length < LEVEL_WINDOW) return { available: false, reason: 'INSUFFICIENT_HISTORY' };
  const window = bars.slice(-LEVEL_WINDOW);
  const high = Math.max(...window.map((b) => b.high));
  const low = Math.min(...window.map((b) => b.low));
  const close = window[window.length - 1].close;
  const pivot = (high + low + close) / 3;
  return {
    pivot: round2(pivot),
    support1: round2(2 * pivot - high),
    support2: round2(pivot - (high - low)),
    resistance1: round2(2 * pivot - low),
    resistance2: round2(pivot + (high - low)),
    window: LEVEL_WINDOW,
    freshness: 'HISTORICAL',
  };
}
