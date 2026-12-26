import { DataFreshness } from '@atp/types';

/** Quotes dated more than this many seconds in the future are treated as clock skew. */
const MAX_FUTURE_SKEW_MS = 5_000;

/** LIVE when the quote is within maxAgeSeconds of now; otherwise STALE. */
export function classifyQuoteAge(
  asOf: Date,
  now: Date,
  maxAgeSeconds: number,
): DataFreshness.LIVE | DataFreshness.STALE {
  const ageMs = now.getTime() - asOf.getTime();
  if (ageMs < -MAX_FUTURE_SKEW_MS || ageMs > maxAgeSeconds * 1000) {
    return DataFreshness.STALE;
  }
  return DataFreshness.LIVE;
}
