/**
 * Exit rules (P3). Ported from the FinGroww `paper_engine/session.py` tiered model (ruled, see ledger):
 *   - progress = (highest - entry) / (target - entry), from the best price since entry
 *   - progress >= breakevenAtProgress: stop moves to entry
 *   - progress >= lockAtProgress: stop moves to entry + lockFraction * (target - entry)
 * Partial booking (50% at 60%) is a quantity action and is not modelled here.
 * Checks, in order: 15:15 IST square-off, target, stop, max hold.
 */
import { istParts } from '../strategy/session-calendar';

export interface OpenPosition {
  entry: number;
  stop: number;
  target: number;
  openedAt: Date;
  highestSinceEntry: number;
}

export interface ExitParams {
  breakevenAtProgress: number;
  lockAtProgress: number;
  lockFraction: number;
  maxHoldMinutes: number;
}

export type ExitReason =
  | 'TARGET_HIT'
  | 'STOP_LOSS_HIT'
  | 'BREAKEVEN_STOP_HIT'
  | 'TRAILING_STOP_PROFIT_HIT'
  | 'INTRADAY_AUTO_SQUAREOFF'
  | 'MAX_HOLD_EXIT';

export interface ExitDecision {
  exit: ExitReason | null;
  newStop?: number;
}

const SQUARE_OFF_MINUTES = 15 * 60 + 15;

export function evaluateExit(pos: OpenPosition, now: Date, price: number, params: ExitParams): ExitDecision {
  if (istParts(now).minutes >= SQUARE_OFF_MINUTES) return { exit: 'INTRADAY_AUTO_SQUAREOFF' };
  if (price >= pos.target) return { exit: 'TARGET_HIT' };
  if (price <= pos.stop) {
    if (pos.stop > pos.entry) return { exit: 'TRAILING_STOP_PROFIT_HIT' };
    if (pos.stop === pos.entry) return { exit: 'BREAKEVEN_STOP_HIT' };
    return { exit: 'STOP_LOSS_HIT' };
  }
  if ((now.getTime() - pos.openedAt.getTime()) / 60_000 >= params.maxHoldMinutes) return { exit: 'MAX_HOLD_EXIT' };

  const distance = pos.target - pos.entry;
  const progress = distance > 0 ? (pos.highestSinceEntry - pos.entry) / distance : 0;
  let candidate = pos.stop;
  if (progress >= params.lockAtProgress) candidate = Math.max(candidate, pos.entry + params.lockFraction * distance);
  else if (progress >= params.breakevenAtProgress) candidate = Math.max(candidate, pos.entry);
  const newStop = candidate > pos.stop ? Number(candidate.toFixed(2)) : undefined;
  return newStop === undefined ? { exit: null } : { exit: null, newStop };
}
