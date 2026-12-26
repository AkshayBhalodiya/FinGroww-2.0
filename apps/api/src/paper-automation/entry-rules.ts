/**
 * Auto-entry rule (P2), from the FinGroww README "Auto Paper-Trade Entry Rules".
 * Price-only: the caller supplies the fresh live price. Slippage and the NSE session gate are
 * applied by the Task 8 service, not here. Uses closed bars only (an open bar is dropped).
 * Ruling: the README's "rising slope" needs the previous EMA20, so `ema20Prev` is an input.
 */
import { OhlcvBar, computeAtr, round2 } from '../strategy/indicators';

export interface EntryInput {
  bars15m: OhlcvBar[];
  livePrice: number;
  quoteAgeSeconds: number;
  ema20: number;
  ema20Prev: number;
  ema50: number;
  sessionVwap: number;
  avgVolume20: number;
  latestVolume: number;
  maxQuoteAgeSeconds: number;
}

export interface EntryDecision {
  signal: 'BUY' | null;
  reason?: 'STALE_FEED' | 'NO_SETUP';
  stop?: number;
  target1?: number;
  target2?: number;
}

const VOLUME_MULTIPLE = 1.2;
const ATR_MULTIPLE = 1.5;
const MIN_STOP_PCT = 0.002;

export function evaluateEntry(input: EntryInput): EntryDecision {
  if (input.quoteAgeSeconds > input.maxQuoteAgeSeconds) return { signal: null, reason: 'STALE_FEED' };

  const closed = input.bars15m.filter((b) => b.isClosed !== false);
  const last = closed[closed.length - 1];
  const atr = computeAtr(closed, 14);
  if (!last || atr === null) return { signal: null, reason: 'NO_SETUP' };

  const trend = input.ema20 > input.ema50 && input.ema20 > input.ema20Prev;
  const vwapOk = input.livePrice >= input.sessionVwap;
  const breakout = input.livePrice > last.high;
  const volumeOk = input.avgVolume20 > 0 && input.latestVolume >= VOLUME_MULTIPLE * input.avgVolume20;
  if (!(trend && vwapOk && breakout && volumeOk)) return { signal: null, reason: 'NO_SETUP' };

  const entry = input.livePrice;
  const distance = Math.max(ATR_MULTIPLE * atr, MIN_STOP_PCT * entry);
  const stop = round2(entry - distance);
  const r = entry - stop;
  return { signal: 'BUY', stop, target1: round2(entry + 1.5 * r), target2: round2(entry + 2 * r) };
}
