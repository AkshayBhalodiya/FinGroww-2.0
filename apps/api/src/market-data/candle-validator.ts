import { createHash } from 'crypto';

export interface RawCandleInput {
  time: Date;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface ValidatedCandleReport {
  valid: boolean;
  reason: string | null;
  duplicateCount: number;
  invalidCount: number;
  gapCount: number;
  isStale: boolean;
  latestBarTime: Date | null;
  candles: Array<{
    openTime: string;
    open: number;
    high: number;
    low: number;
    close: number;
    volume: number;
    isClosed: boolean;
  }>;
}

export function validateMarketCandles(
  raw: RawCandleInput[] | null | undefined,
  options: {
    interval: '1d' | '15m';
    minBars?: number;
    maxStaleMs?: number;
    nowMs?: number;
    isBarClosedFn?: (barTime: Date, interval: '1d' | '15m', nowMs: number) => boolean;
  },
): ValidatedCandleReport {
  const minBars = options.minBars ?? 52;
  const nowMs = options.nowMs ?? Date.now();
  const maxStaleMs =
    options.maxStaleMs ?? (options.interval === '15m' ? 4 * 24 * 60 * 60_000 : 7 * 24 * 60 * 60_000);
  const maxGapMs =
    options.interval === '15m' ? 3 * 24 * 60 * 60_000 : 6 * 24 * 60 * 60_000;

  if (!raw || !Array.isArray(raw) || raw.length === 0) {
    return {
      valid: false,
      reason: 'INCOMPLETE_OR_FAILED_FEED: Provider returned null or empty candle array',
      duplicateCount: 0,
      invalidCount: 0,
      gapCount: 0,
      isStale: true,
      latestBarTime: null,
      candles: [],
    };
  }

  let duplicateCount = 0;
  let invalidCount = 0;
  const byTime = new Map<number, RawCandleInput>();

  for (const b of raw) {
    if (!b || !(b.time instanceof Date) && typeof b.time !== 'string') {
      invalidCount += 1;
      continue;
    }
    const t = new Date(b.time).getTime();
    if (!Number.isFinite(t) || t > nowMs + 5 * 60_000) {
      invalidCount += 1;
      continue;
    }
    if (
      !Number.isFinite(b.open) ||
      !Number.isFinite(b.high) ||
      !Number.isFinite(b.low) ||
      !Number.isFinite(b.close) ||
      !Number.isFinite(b.volume) ||
      b.open <= 0 ||
      b.high <= 0 ||
      b.low <= 0 ||
      b.close <= 0 ||
      b.volume < 0 ||
      b.high < b.low ||
      b.high < Math.max(b.open, b.close) ||
      b.low > Math.min(b.open, b.close)
    ) {
      invalidCount += 1;
      continue;
    }
    if (byTime.has(t)) {
      duplicateCount += 1;
    }
    byTime.set(t, { ...b, time: new Date(t) });
  }

  const sorted = [...byTime.entries()].sort((a, b) => a[0] - b[0]);
  let gapCount = 0;
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i][0] - sorted[i - 1][0] > maxGapMs) {
      gapCount += 1;
    }
  }

  const candles = sorted.map(([, b]) => ({
    openTime: b.time.toISOString(),
    open: b.open,
    high: b.high,
    low: b.low,
    close: b.close,
    volume: b.volume,
    isClosed: options.isBarClosedFn ? options.isBarClosedFn(b.time, options.interval, nowMs) : true,
  }));

  const latestBarTime = sorted.length > 0 ? sorted[sorted.length - 1][1].time : null;
  const isStale = !latestBarTime || nowMs - latestBarTime.getTime() > maxStaleMs;

  if (isStale) {
    return {
      valid: false,
      reason: `STALE_MARKET_DATA: Latest bar (${latestBarTime?.toISOString() ?? 'none'}) exceeds max age`,
      duplicateCount,
      invalidCount,
      gapCount,
      isStale: true,
      latestBarTime,
      candles,
    };
  }

  if (candles.length < minBars) {
    return {
      valid: false,
      reason: `INSUFFICIENT_CANDLES: ${candles.length} valid bars < ${minBars} required`,
      duplicateCount,
      invalidCount,
      gapCount,
      isStale: false,
      latestBarTime,
      candles,
    };
  }

  return {
    valid: true,
    reason: null,
    duplicateCount,
    invalidCount,
    gapCount,
    isStale: false,
    latestBarTime,
    candles,
  };
}

export function buildDeterministicSignalKey(params: {
  symbol: string;
  category: string;
  direction: string;
  strategyType: string;
  timeframe: string;
  barCloseTimeIso: string;
  ruleVersion: string;
}): string {
  const canonical = [
    params.symbol.toUpperCase().trim(),
    params.category,
    params.direction,
    params.strategyType.trim(),
    params.timeframe.trim(),
    params.barCloseTimeIso,
    params.ruleVersion,
  ].join('|');
  return createHash('sha256').update(canonical).digest('hex').slice(0, 32);
}
