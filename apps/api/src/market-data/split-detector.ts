import { ProviderCandle } from './market-data.provider';

/** A bar is suspect when price moves by more than this factor in one bar... */
export const SPLIT_PRICE_LOW = 0.6;
export const SPLIT_PRICE_HIGH = 1.6;
/** ...and volume moves by at least this factor in the same bar (a split normally trades more shares). */
export const SPLIT_VOLUME_LOW = 0.5;
export const SPLIT_VOLUME_HIGH = 2.0;

/** Indexes of bars that look like an unadjusted split (Phase 2 Review Focus 3). Returns the later bar of each pair. */
export function flagSuspectedSplits(bars: ProviderCandle[]): number[] {
  const flagged: number[] = [];
  for (let i = 1; i < bars.length; i++) {
    const prev = bars[i - 1];
    const cur = bars[i];
    if (prev.close <= 0 || prev.volume <= 0) continue;
    const priceRatio = cur.close / prev.close;
    const volumeRatio = cur.volume / prev.volume;
    const priceJump = priceRatio <= SPLIT_PRICE_LOW || priceRatio >= SPLIT_PRICE_HIGH;
    const volumeJump = volumeRatio <= SPLIT_VOLUME_LOW || volumeRatio >= SPLIT_VOLUME_HIGH;
    if (priceJump && volumeJump) flagged.push(i);
  }
  return flagged;
}
