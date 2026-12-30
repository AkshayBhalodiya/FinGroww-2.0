/**
 * Pure rules for the AI auto-trade loop: entry checks and sizing, the trailing stop, and which BUY order
 * protects an open position. No I/O, so every rule is unit tested.
 */
import { OhlcvBar } from '../strategy/indicators';
import { computeAdx } from '../strategy/indicators-extended';

/** Matches computeFill: 5 bps slippage and 0.03% charges on each side, plus a flat Rs 20 per order. */
const SLIPPAGE_RATE = 0.0005;
const CHARGE_RATE = 0.0003;
const FLAT_CHARGE = 20;
const ROUND_TRIP_RATE = 2 * (SLIPPAGE_RATE + CHARGE_RATE);

export const ENTRY_ZONE_TOLERANCE = 0.005;
export const MIN_REWARD_RISK = 0.9;
export const MAX_POSITION_FRACTION = 0.25;
/** Gross reward at target must be at least this multiple of the round-trip cost. */
export const MIN_REWARD_TO_COST = 3;

const BREAKEVEN_AT_PROGRESS = 0.45;
const LOCK_AT_PROGRESS = 0.75;
const LOCK_FRACTION = 0.7;

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export interface EntryPlanInput {
  ltp: number;
  setup: { entryZone: { min: number; max: number }; stopLoss: number; targets: number[] };
  /** Cash plus open positions at cost. */
  equity: number;
  /** Cash not reserved by pending orders. */
  availableCash: number;
  riskPercent: number;
  /** BALANCE ignores the risk budget and sizes by capital and cash only. */
  sizing?: 'BALANCE' | 'RISK';
}

export type EntryPlan =
  | { ok: true; quantity: number; stopLoss: number; target: number; trailTarget: number }
  | { ok: false; reason: string };

export function planEntry({ ltp, setup, equity, availableCash, riskPercent, sizing = 'RISK' }: EntryPlanInput): EntryPlan {
  const { entryZone, stopLoss } = setup;
  const target = setup.targets[0];
  const skip = (reason: string): EntryPlan => ({ ok: false, reason });

  if (ltp < entryZone.min * (1 - ENTRY_ZONE_TOLERANCE) || ltp > entryZone.max * (1 + ENTRY_ZONE_TOLERANCE)) {
    return skip(`LTP ₹${ltp} outside entry zone ₹${entryZone.min}-${entryZone.max}`);
  }
  if (ltp <= stopLoss) return skip(`LTP ₹${ltp} is already at or below stop ₹${stopLoss}`);
  if (!target || target <= ltp) return skip('No target above the live price');

  const riskPerUnit = ltp - stopLoss;
  const rewardRisk = (target - ltp) / riskPerUnit;
  if (rewardRisk < MIN_REWARD_RISK) return skip(`Reward:risk ${rewardRisk.toFixed(2)} is below ${MIN_REWARD_RISK}`);

  // A stopped-out trade also pays both sides' costs, so they come out of the risk budget.
  const riskBudget = (equity * riskPercent) / 100;
  const byRisk =
    sizing === 'BALANCE' ? Infinity : Math.floor((riskBudget - 2 * FLAT_CHARGE) / (riskPerUnit + ltp * ROUND_TRIP_RATE));
  if (byRisk < 1) return skip('Risk budget is too small for one share');
  const byCap = Math.floor((equity * MAX_POSITION_FRACTION) / ltp);
  const byCash = Math.floor((availableCash - FLAT_CHARGE) / (ltp * (1 + SLIPPAGE_RATE) * (1 + CHARGE_RATE)));
  const quantity = Math.min(byRisk, byCap, byCash);
  if (quantity < 1) return skip('Not enough capital or available cash for one share');

  const reward = quantity * (target - ltp);
  const cost = 2 * FLAT_CHARGE + quantity * ltp * ROUND_TRIP_RATE;
  if (reward < MIN_REWARD_TO_COST * cost) return skip('Charges and slippage are too large for this trade size');

  // Entry checks use T1. The position is booked at T2, while the stop still ratchets on progress to T1.
  return { ok: true, quantity, stopLoss, target: setup.targets[1] ?? target, trailTarget: target };
}

/** A signal is skipped once price has run this far above the close it was measured on. */
const MAX_LAB_CHASE = 0.03;

/**
 * Sizing for a strategy lab signal. It has a stop and no target: the strategy's own rule closes it.
 */
export function planLabEntry(input: {
  ltp: number;
  signal: { close: number; stop: number };
  equity: number;
  availableCash: number;
  riskPercent: number;
  sizing?: 'BALANCE' | 'RISK';
}): { ok: true; quantity: number; stopLoss: number } | { ok: false; reason: string } {
  const { ltp, signal, equity, availableCash, riskPercent, sizing = 'RISK' } = input;
  if (ltp <= signal.stop) return { ok: false, reason: `LTP ₹${ltp} is already at or below stop ₹${round2(signal.stop)}` };
  if (ltp > signal.close * (1 + MAX_LAB_CHASE)) {
    return { ok: false, reason: `LTP ₹${ltp} has run too far above the signal close ₹${signal.close}` };
  }
  const riskPerUnit = ltp - signal.stop;
  const byRisk =
    sizing === 'BALANCE'
      ? Infinity
      : Math.floor(((equity * riskPercent) / 100 - 2 * FLAT_CHARGE) / (riskPerUnit + ltp * ROUND_TRIP_RATE));
  const byCap = Math.floor((equity * MAX_POSITION_FRACTION) / ltp);
  const byCash = Math.floor((availableCash - FLAT_CHARGE) / (ltp * (1 + SLIPPAGE_RATE) * (1 + CHARGE_RATE)));
  const quantity = Math.min(byRisk, byCap, byCash);
  if (quantity < 1) return { ok: false, reason: 'Not enough capital, cash or risk budget for one share' };
  return { ok: true, quantity, stopLoss: round2(signal.stop) };
}

export const TREND_SMA_DAYS = 200;
/** The stock scanner also needs NIFTY above this shorter average, and the stock itself in a clear trend. */
export const SHORT_TREND_SMA_DAYS = 50;
export const MIN_TREND_ADX = 22;
const MAX_INDEX_BAR_AGE_DAYS = 10;
const IST_OFFSET_MS = 5.5 * 60 * 60_000;

function istDate(time: Date): string {
  return new Date(time.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

/**
 * New auto buys need NIFTY's last completed close above its 200-day average. Today's bar is still forming, so
 * it is ignored. Missing or old data blocks buying: an unknown trend is not treated as an up trend.
 */
export function marketTrendGate(
  bars: Array<{ time: Date; close: number }> | null,
  now: Date,
  days = TREND_SMA_DAYS,
): { allowed: true } | { allowed: false; reason: string; dataMissing?: true } {
  const today = istDate(now);
  const closed = (bars ?? []).filter((b) => istDate(b.time) < today).sort((a, b) => a.time.getTime() - b.time.getTime());
  const last = closed[closed.length - 1];
  if (closed.length < days || now.getTime() - last.time.getTime() > MAX_INDEX_BAR_AGE_DAYS * 86_400_000) {
    return { allowed: false, reason: 'NIFTY history unavailable; new auto buys are paused', dataMissing: true };
  }
  const average = closed.slice(-days).reduce((total, b) => total + b.close, 0) / days;
  if (last.close > average) return { allowed: true };
  return {
    allowed: false,
    reason: `NIFTY ${round2(last.close)} is below its ${days}-day average ${round2(average)}; new auto buys are paused`,
  };
}

/** ADX(14) on completed days, or null when there is not enough history. 22 and above is a clear trend. */
export function trendStrength(
  bars: Array<{ time: Date; open: number; high: number; low: number; close: number; volume: number }> | null,
  now: Date,
): number | null {
  const today = istDate(now);
  const closed: OhlcvBar[] = (bars ?? [])
    .filter((b) => istDate(b.time) < today)
    .sort((a, b) => a.time.getTime() - b.time.getTime())
    .map((b) => ({ ...b, openTime: b.time.toISOString() }));
  const adx = computeAdx(closed, 14).at(-1);
  return adx !== undefined && Number.isFinite(adx) ? round2(adx) : null;
}

/** Lowest reference price at which closing the whole position loses nothing after slippage and charges. */
export function breakevenPrice(
  averagePrice: number,
  quantity: number,
  rates = { slippage: SLIPPAGE_RATE, charge: CHARGE_RATE },
): number {
  const cost = quantity * averagePrice * (1 + rates.charge) + 2 * FLAT_CHARGE;
  const price = cost / (quantity * (1 - rates.slippage) * (1 - rates.charge));
  // Round up to the next paisa, plus one for the rounding inside the fill itself.
  return round2(Math.ceil(price * 100) / 100 + 0.01);
}

export function planTrailingStop(pos: {
  averagePrice: number;
  quantity: number;
  stopLoss?: number;
  target: number;
  ltp: number;
  /** Cost rates of the instrument; stock rates when omitted. */
  rates?: { slippage: number; charge: number };
}): { stopLoss: number; stage: 'BREAKEVEN_LOCKED' | 'LOCK_70_PCT_PROFIT' } | null {
  const { averagePrice, quantity, target, ltp } = pos;
  if (target <= averagePrice) return null;
  const progress = (ltp - averagePrice) / (target - averagePrice);
  if (progress < BREAKEVEN_AT_PROGRESS) return null;

  const breakeven = breakevenPrice(averagePrice, quantity, pos.rates);
  const locking = progress >= LOCK_AT_PROGRESS;
  const candidate = locking ? Math.max(breakeven, round2(averagePrice + LOCK_FRACTION * (ltp - averagePrice))) : breakeven;
  if (candidate >= ltp || candidate <= (pos.stopLoss ?? 0)) return null;
  return { stopLoss: candidate, stage: locking ? 'LOCK_70_PCT_PROFIT' : 'BREAKEVEN_LOCKED' };
}

/**
 * The BUY order whose stop/target protects the open position. `orders` are one symbol's filled orders,
 * oldest first. Orders from a position that has since gone flat are ignored.
 */
export function protectiveOrder<T extends { side: string; quantity: number; stopLoss?: number; targetPrice?: number }>(
  orders: T[],
): T | undefined {
  let held = 0;
  let protector: T | undefined;
  for (const order of orders) {
    if (order.side === 'BUY') {
      held += order.quantity;
      if (order.stopLoss || order.targetPrice) protector = order;
    } else {
      held -= order.quantity;
      if (held <= 0) protector = undefined;
    }
  }
  return protector;
}

/**
 * Adaptive position-sizing multiplier based on recent closed-trade P&Ls (most recent first):
 * - 2+ consecutive losses -> 0.50x (drawdown protection)
 * - 1 recent loss         -> 0.75x
 * - 3+ consecutive wins   -> 1.15x (capped boost)
 * - otherwise             -> 1.00x
 */
export function computeAdaptiveRiskMultiplier(recentPnls: number[]): number {
  if (recentPnls.length === 0) return 1;
  let lossStreak = 0;
  for (const p of recentPnls) {
    if (p < 0) lossStreak += 1;
    else break;
  }
  if (lossStreak >= 2) return 0.5;
  if (lossStreak === 1) return 0.75;

  let winStreak = 0;
  for (const p of recentPnls) {
    if (p > 0) winStreak += 1;
    else break;
  }
  if (winStreak >= 3) return 1.15;
  return 1;
}
