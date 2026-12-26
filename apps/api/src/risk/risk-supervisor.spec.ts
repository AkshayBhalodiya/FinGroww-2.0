import { DEFAULT_RISK_LIMITS, RiskState, evaluateEntry, recordExit } from './risk-supervisor';

const base: RiskState = {
  consecutiveLosses: 0,
  cooldownUntil: null,
  dayKey: '2026-11-02',
  dayStartCapital: 100000,
  dayPnl: 0,
  openPositions: 0,
};
const at = (minutes: number) => new Date(Date.UTC(2026, 10, 2, 4, 30) + minutes * 60_000);
const ok = { rewardRisk: 2, now: at(0) };

describe('risk supervisor', () => {
  it('two losing exits start a 45-minute cooldown (Review Focus 3)', () => {
    let s = recordExit(base, { pnl: -500, now: at(0) }, DEFAULT_RISK_LIMITS);
    expect(s.cooldownUntil).toBeNull();
    s = recordExit(s, { pnl: -500, now: at(0) }, DEFAULT_RISK_LIMITS);
    expect(s.cooldownUntil).toEqual(at(45));
    expect(evaluateEntry(s, { rewardRisk: 2, now: at(44) }, DEFAULT_RISK_LIMITS)).toEqual({
      allowed: false,
      code: 'COOLDOWN_ACTIVE',
    });
    expect(evaluateEntry(s, { rewardRisk: 2, now: at(46) }, DEFAULT_RISK_LIMITS)).toEqual({ allowed: true });
  });

  it('a winning exit resets consecutive losses', () => {
    let s = recordExit(base, { pnl: -500, now: at(0) }, DEFAULT_RISK_LIMITS);
    s = recordExit(s, { pnl: 800, now: at(1) }, DEFAULT_RISK_LIMITS);
    expect(s.consecutiveLosses).toBe(0);
  });

  it('3.0% daily drawdown blocks entries with DAILY_DRAWDOWN_REACHED', () => {
    const s = { ...base, dayPnl: -3000 };
    expect(evaluateEntry(s, ok, DEFAULT_RISK_LIMITS)).toEqual({ allowed: false, code: 'DAILY_DRAWDOWN_REACHED' });
    expect(evaluateEntry({ ...base, dayPnl: -2999 }, ok, DEFAULT_RISK_LIMITS)).toEqual({ allowed: true });
  });

  it('kill switch blocks regardless of other state', () => {
    expect(evaluateEntry(base, ok, { ...DEFAULT_RISK_LIMITS, killSwitch: true })).toEqual({
      allowed: false,
      code: 'KILL_SWITCH',
    });
    const cooling = { ...base, cooldownUntil: at(45), dayPnl: -9999 };
    expect(evaluateEntry(cooling, ok, { ...DEFAULT_RISK_LIMITS, killSwitch: true })).toEqual({
      allowed: false,
      code: 'KILL_SWITCH',
    });
  });

  it('check order: cooldown is reported before drawdown, positions and RR', () => {
    const s = { ...base, cooldownUntil: at(45), dayPnl: -9999, openPositions: 9 };
    expect(evaluateEntry(s, { rewardRisk: 0.1, now: at(0) }, DEFAULT_RISK_LIMITS)).toEqual({
      allowed: false,
      code: 'COOLDOWN_ACTIVE',
    });
  });

  it('five open positions block a sixth with MAX_POSITIONS', () => {
    expect(evaluateEntry({ ...base, openPositions: 5 }, ok, DEFAULT_RISK_LIMITS)).toEqual({
      allowed: false,
      code: 'MAX_POSITIONS',
    });
    expect(evaluateEntry({ ...base, openPositions: 4 }, ok, DEFAULT_RISK_LIMITS)).toEqual({ allowed: true });
  });

  it('reward/risk 1.49 is refused and 1.5 is allowed', () => {
    expect(evaluateEntry(base, { rewardRisk: 1.49, now: at(0) }, DEFAULT_RISK_LIMITS)).toEqual({
      allowed: false,
      code: 'RR_BELOW_MINIMUM',
    });
    expect(evaluateEntry(base, { rewardRisk: 1.5, now: at(0) }, DEFAULT_RISK_LIMITS)).toEqual({ allowed: true });
  });

  it('defaults match D6', () => {
    expect(DEFAULT_RISK_LIMITS).toEqual({
      killSwitch: false,
      maxDailyDrawdownPct: 3,
      cooldownMinutes: 45,
      maxConsecutiveLosses: 2,
      maxOpenPositions: 5,
      minRewardRisk: 1.5,
    });
  });
});
