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

export interface ReportCardRow {
  /** IST month, YYYY-MM. */
  month: string;
  strategy: string;
  targetHit: number;
  stopped: number;
  successPercent: number;
}

/** Results of decided setups by IST month and strategy, newest month first. */
export function reportCard(rows: Array<{ strategy: string; status: SetupStatus; closedAt: Date }>): ReportCardRow[] {
  const groups = new Map<string, ReportCardRow>();
  for (const row of rows) {
    const hit = row.status === SetupStatus.TARGET_1_REACHED;
    if (!hit && row.status !== SetupStatus.STOP_REACHED) continue;
    const month = new Date(row.closedAt.getTime() + 5.5 * 3600_000).toISOString().slice(0, 7);
    const key = `${month}|${row.strategy}`;
    const group = groups.get(key) ?? { month, strategy: row.strategy, targetHit: 0, stopped: 0, successPercent: 0 };
    if (hit) group.targetHit += 1;
    else group.stopped += 1;
    group.successPercent = Math.round((group.targetHit / (group.targetHit + group.stopped)) * 100);
    groups.set(key, group);
  }
  return [...groups.values()].sort((a, b) => b.month.localeCompare(a.month) || a.strategy.localeCompare(b.strategy));
}
