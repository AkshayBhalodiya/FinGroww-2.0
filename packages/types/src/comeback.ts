import type { ComeBackSide, ComeBackSignals } from './phase2';
import type { ComeBackDeskSettings } from './phase3';

export type ComeBackStrategy = 'orb' | 'range';

const CONFIRMED_TIERS = { TIERED: ['A', 'B', 'C'], DAY: ['A', 'B'], FIVE_DAY: ['A'] };

/** The signal the desk acts on: a breakout that is confirmed enough comes before a range move. */
export function comeBackSignal(
  signals: ComeBackSignals,
  desk: Pick<ComeBackDeskSettings, 'strategies' | 'confirmation'>,
): { strategy: ComeBackStrategy; side: ComeBackSide } | null {
  const { orb, range } = signals;
  if (orb && desk.strategies.includes('orb') && CONFIRMED_TIERS[desk.confirmation].includes(orb.tier)) {
    return { strategy: 'orb', side: orb.side };
  }
  if (range && desk.strategies.includes('range')) return { strategy: 'range', side: range.side };
  return null;
}

/** Stop-loss a percent under the option price; the target is `targetR` times that risk above it. */
export function comeBackLegLevels(ltp: number, desk: Pick<ComeBackDeskSettings, 'stopPct' | 'targetR'>): { stopLoss: number; target: number } {
  // Option prices move in steps of 0.05.
  const tick = (value: number) => Math.round(Math.round(value * 20) * 5) / 100;
  const stopLoss = tick(ltp * (1 - desk.stopPct / 100));
  return { stopLoss, target: tick(ltp + desk.targetR * (ltp - stopLoss)) };
}

/** True while the desk still waits after its last exit on an index: one wait for the same side, one for the opposite. */
export function comeBackCooling(
  exit: { side: ComeBackSide; at: Date } | null,
  side: ComeBackSide,
  now: Date,
  desk: Pick<ComeBackDeskSettings, 'reentryMinutes' | 'flipMinutes'>,
): boolean {
  if (!exit) return false;
  const minutes = exit.side === side ? desk.reentryMinutes : desk.flipMinutes;
  return now.getTime() - exit.at.getTime() < minutes * 60_000;
}
