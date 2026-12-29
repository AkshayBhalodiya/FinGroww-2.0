import { SetupItem, SetupStatus } from './trading';

/** How followed setups turned out. Only activated setups that hit the target or the stop count as decided. */
export function setupRecord(items: SetupItem[]) {
  const of = (...statuses: SetupStatus[]) => items.filter((s) => statuses.includes(s.status));
  const targetHit = of(SetupStatus.TARGET_1_REACHED);
  const stopped = of(SetupStatus.STOP_REACHED).length;
  const decided = targetHit.length + stopped;
  return {
    running: of(SetupStatus.TRIGGERED),
    failed: of(SetupStatus.STOP_REACHED, SetupStatus.INVALIDATED),
    targetHit,
    expired: of(SetupStatus.EXPIRED),
    decided,
    successPercent: decided > 0 ? Math.round((targetHit.length / decided) * 100) : null,
  };
}
