/**
 * Risk supervisor (A2, A5, A7, A8, D6). Pure functions over a per-user RiskState.
 * Entry checks run in this order: kill switch, cooldown, daily drawdown, open positions, reward/risk.
 * The caller owns the IST day rollover (resets dayStartCapital and dayPnl) and openPositions.
 */
export interface RiskLimits {
  killSwitch: boolean;
  maxDailyDrawdownPct: number;
  cooldownMinutes: number;
  maxConsecutiveLosses: number;
  maxOpenPositions: number;
  minRewardRisk: number;
}

export const DEFAULT_RISK_LIMITS: RiskLimits = {
  killSwitch: false,
  maxDailyDrawdownPct: 3,
  cooldownMinutes: 45,
  maxConsecutiveLosses: 2,
  maxOpenPositions: 5,
  minRewardRisk: 1.5,
};

export interface RiskState {
  consecutiveLosses: number;
  cooldownUntil: Date | null;
  dayKey: string;
  dayStartCapital: number;
  dayPnl: number;
  openPositions: number;
}

export type RiskBlockCode = 'KILL_SWITCH' | 'COOLDOWN_ACTIVE' | 'DAILY_DRAWDOWN_REACHED' | 'MAX_POSITIONS' | 'RR_BELOW_MINIMUM';

export type EntryDecision = { allowed: true } | { allowed: false; code: RiskBlockCode };

export function evaluateEntry(
  state: RiskState,
  proposal: { rewardRisk: number; now: Date },
  limits: RiskLimits,
): EntryDecision {
  if (limits.killSwitch) return { allowed: false, code: 'KILL_SWITCH' };
  if (state.cooldownUntil && proposal.now.getTime() < state.cooldownUntil.getTime()) {
    return { allowed: false, code: 'COOLDOWN_ACTIVE' };
  }
  const drawdownPct = state.dayStartCapital > 0 ? (-state.dayPnl / state.dayStartCapital) * 100 : 0;
  if (drawdownPct >= limits.maxDailyDrawdownPct) return { allowed: false, code: 'DAILY_DRAWDOWN_REACHED' };
  if (state.openPositions >= limits.maxOpenPositions) return { allowed: false, code: 'MAX_POSITIONS' };
  if (proposal.rewardRisk < limits.minRewardRisk) return { allowed: false, code: 'RR_BELOW_MINIMUM' };
  return { allowed: true };
}

/**
 * A losing exit adds to consecutiveLosses; reaching maxConsecutiveLosses starts the cooldown.
 * A winning or flat exit resets consecutiveLosses. Returns a new state.
 */
export function recordExit(
  state: RiskState,
  exit: { pnl: number; now: Date },
  limits: RiskLimits,
): RiskState {
  const dayPnl = state.dayPnl + exit.pnl;
  if (exit.pnl < 0) {
    const consecutiveLosses = state.consecutiveLosses + 1;
    const cooldownUntil =
      consecutiveLosses >= limits.maxConsecutiveLosses
        ? new Date(exit.now.getTime() + limits.cooldownMinutes * 60_000)
        : state.cooldownUntil;
    return { ...state, dayPnl, consecutiveLosses, cooldownUntil };
  }
  return { ...state, dayPnl, consecutiveLosses: 0 };
}
