/**
 * Where a published setup stands, worked out from the bars since it was published. Pure and repeatable, so a
 * server that was asleep catches up on its next run.
 */
import { SetupCategory, SetupDirection, SetupStatus, looksLikeCorporateAction } from '@atp/types';

export interface LifecycleSetup {
  direction: SetupDirection;
  category: SetupCategory;
  entryZone: { min: number; max: number };
  stopLoss: number;
  targets: number[];
  createdAt: Date;
  /** Last moment the entry may still be taken. */
  validUntil: Date;
}

export interface LifecycleBar {
  time: Date;
  high: number;
  low: number;
}

export interface Lifecycle {
  status: SetupStatus;
  activatedAt?: Date;
  closedAt?: Date;
  reason?: string;
}

const DAY_MS = 86_400_000;
/** How long an activated setup is followed before it is closed without a result. */
const MAX_HOLD_DAYS = 21;
const MAX_POSITIONAL_HOLD_DAYS = 42;

export function evaluateSetup(setup: LifecycleSetup, bars: LifecycleBar[], now: Date): Lifecycle {
  const buy = setup.direction === SetupDirection.BUY;
  // A sell setup is a buy setup with every price negated.
  const sign = buy ? 1 : -1;
  const zoneLow = buy ? setup.entryZone.min : -setup.entryZone.max;
  const zoneHigh = buy ? setup.entryZone.max : -setup.entryZone.min;
  const stop = sign * setup.stopLoss;
  const target = setup.targets[0] === undefined ? Infinity : sign * setup.targets[0];
  const holdDays = setup.category === SetupCategory.POSITIONAL ? MAX_POSITIONAL_HOLD_DAYS : MAX_HOLD_DAYS;

  const since = bars
    .filter((b) => b.time >= setup.createdAt)
    .sort((a, b) => a.time.getTime() - b.time.getTime());
  let activatedAt: Date | undefined;
  const close = (status: SetupStatus, at: Date, reason: string): Lifecycle => ({
    status,
    ...(activatedAt && { activatedAt }),
    closedAt: at,
    reason,
  });

  for (const b of since) {
    const high = buy ? b.high : -b.low;
    const low = buy ? b.low : -b.high;
    let justActivated = false;
    if (!activatedAt) {
      if (b.time > setup.validUntil) break;
      if (low <= zoneHigh && high >= zoneLow) {
        activatedAt = b.time;
        justActivated = true;
      } else if (low <= stop) {
        return close(SetupStatus.INVALIDATED, b.time, `Price reached the stop ₹${setup.stopLoss} before the entry zone`);
      } else if (low > zoneHigh && high >= target) {
        return close(SetupStatus.INVALIDATED, b.time, `Price ran to the target ₹${setup.targets[0]} without coming to the entry zone`);
      } else continue;
    }
    if (b.time.getTime() - activatedAt.getTime() > holdDays * DAY_MS) break;
    if (buy && looksLikeCorporateAction(b.high, setup.stopLoss)) {
      return close(SetupStatus.EXPIRED, b.time, 'Price changed too sharply to judge: possible split or bonus');
    }
    // The stop is checked first: within one bar the order of prices is unknown.
    if (low <= stop) return close(SetupStatus.STOP_REACHED, b.time, `Failed: price hit the stop ₹${setup.stopLoss}`);
    // On the entry bar the high may have come before the entry.
    if (!justActivated && high >= target) {
      return close(SetupStatus.TARGET_1_REACHED, b.time, `Price reached target ₹${setup.targets[0]}`);
    }
  }

  if (activatedAt) {
    const deadline = new Date(activatedAt.getTime() + holdDays * DAY_MS);
    return now > deadline
      ? close(SetupStatus.EXPIRED, deadline, `Neither the stop nor the target was reached in ${holdDays} days`)
      : { status: SetupStatus.TRIGGERED, activatedAt };
  }
  return now > setup.validUntil
    ? close(SetupStatus.EXPIRED, setup.validUntil, 'Price did not reach the entry zone in time')
    : { status: SetupStatus.ACTIVE };
}
