/**
 * Replays a scanner rejection against the daily candles that came after it, to
 * see whether refusing the trade avoided a loss or gave up a win.
 */
export type RejectionService = 'DIRECTIONAL' | 'SWING' | 'POSITIONAL' | 'ZTH' | 'COMEBACK';

export type RejectionVerdict = 'SAVED_LOSS' | 'MISSED_WINNER' | 'NEUTRAL' | 'PENDING' | 'NO_DATA';

export interface RejectionRecord {
  symbol: string;
  service: RejectionService;
  gate: string;
  reason: string;
  direction: 'BUY' | 'SELL';
  entry: number;
  stop: number;
  target: number;
  rejectedAt: Date;
}

export interface ReplayBar {
  time: Date;
  open: number;
  high: number;
  low: number;
  close: number;
}

export interface ReplayResult {
  verdict: RejectionVerdict;
  /** Result in multiples of the amount risked to the stop. */
  r: number;
  exit: number | null;
  exitAt: Date | null;
}

export type ReplayedRejection = RejectionRecord & ReplayResult;

export interface RejectionTotals {
  total: number;
  savedLoss: number;
  missedWinner: number;
  neutral: number;
  pending: number;
  noData: number;
  accuracyPercent: number | null;
  savedR: number;
  missedR: number;
  netR: number;
}

/** A trade that reaches neither level in this many sessions is closed. */
export const MAX_SESSIONS = 20;

const round2 = (n: number) => Math.round(n * 100) / 100;

export const istDay = (date: Date) => new Date(date.getTime() + 5.5 * 3_600_000).toISOString().slice(0, 10);

export function replayRejection(rejection: RejectionRecord, bars: ReplayBar[]): ReplayResult {
  const { entry, stop, target, direction, rejectedAt } = rejection;
  const sign = direction === 'BUY' ? 1 : -1;
  const risk = (entry - stop) * sign;
  const noData: ReplayResult = { verdict: 'NO_DATA', r: 0, exit: null, exitAt: null };
  if (!(risk > 0) || !((target - entry) * sign > 0)) return noData;

  // The rejection day's own candle includes prices seen before the rejection.
  const from = istDay(rejectedAt);
  const later = bars.filter((b) => istDay(b.time) > from).slice(0, MAX_SESSIONS);
  if (!later.length) return noData;

  const closed = (verdict: RejectionVerdict, exit: number, exitAt: Date): ReplayResult => ({
    verdict,
    r: round2(((exit - entry) * sign) / risk),
    exit,
    exitAt,
  });

  for (const bar of later) {
    const worst = sign === 1 ? bar.low : bar.high;
    const best = sign === 1 ? bar.high : bar.low;
    // Both levels inside one bar: the order is unknown, so assume the stop.
    if ((worst - stop) * sign <= 0) {
      return closed('SAVED_LOSS', (bar.open - stop) * sign < 0 ? bar.open : stop, bar.time);
    }
    if ((best - target) * sign >= 0) {
      return closed('MISSED_WINNER', (bar.open - target) * sign > 0 ? bar.open : target, bar.time);
    }
  }

  const last = later[later.length - 1];
  return closed(later.length >= MAX_SESSIONS ? 'NEUTRAL' : 'PENDING', last.close, last.time);
}

/**
 * The same question answered inside the day: minute bars after the refusal, on its own IST day. A trade
 * that reaches neither level is closed at that day's last price.
 */
export function replayIntraday(
  trade: Pick<RejectionRecord, 'direction' | 'entry' | 'stop' | 'target' | 'rejectedAt'>,
  bars: ReplayBar[],
): ReplayResult {
  const { entry, stop, target, direction, rejectedAt } = trade;
  const sign = direction === 'BUY' ? 1 : -1;
  const risk = (entry - stop) * sign;
  const later = bars.filter((b) => b.time > rejectedAt && istDay(b.time) === istDay(rejectedAt));
  if (!(risk > 0) || !((target - entry) * sign > 0) || !later.length) return { verdict: 'NO_DATA', r: 0, exit: null, exitAt: null };

  const closed = (verdict: RejectionVerdict, exit: number, exitAt: Date): ReplayResult => ({ verdict, r: round2(((exit - entry) * sign) / risk), exit, exitAt });
  for (const bar of later) {
    if (((sign === 1 ? bar.low : bar.high) - stop) * sign <= 0) return closed('SAVED_LOSS', (bar.open - stop) * sign < 0 ? bar.open : stop, bar.time);
    if (((sign === 1 ? bar.high : bar.low) - target) * sign >= 0) return closed('MISSED_WINNER', (bar.open - target) * sign > 0 ? bar.open : target, bar.time);
  }
  const last = later[later.length - 1];
  return closed('NEUTRAL', last.close, last.time);
}

function totals(rows: ReplayedRejection[]): RejectionTotals {
  const count = (v: RejectionVerdict) => rows.filter((r) => r.verdict === v);
  const saved = count('SAVED_LOSS');
  const missed = count('MISSED_WINNER');
  const decided = saved.length + missed.length;
  const sum = (list: ReplayedRejection[]) => list.reduce((a, b) => a + Math.abs(b.r), 0);
  const savedR = round2(sum(saved));
  const missedR = round2(sum(missed));
  return {
    total: rows.length,
    savedLoss: saved.length,
    missedWinner: missed.length,
    neutral: count('NEUTRAL').length,
    pending: count('PENDING').length,
    noData: count('NO_DATA').length,
    accuracyPercent: decided ? round2((saved.length / decided) * 100) : null,
    savedR,
    missedR,
    netR: round2(missedR - savedR),
  };
}

function groupBy(rows: ReplayedRejection[], key: (r: ReplayedRejection) => string) {
  const groups = new Map<string, ReplayedRejection[]>();
  for (const row of rows) groups.set(key(row), [...(groups.get(key(row)) ?? []), row]);
  return [...groups.entries()].map(([name, list]) => ({ name, ...totals(list) }));
}

export function buildRejectionReport(rows: ReplayedRejection[]) {
  return {
    summary: totals(rows),
    byService: groupBy(rows, (r) => r.service).sort((a, b) => b.total - a.total),
    byGate: groupBy(rows, (r) => r.gate).sort((a, b) => b.total - a.total),
    byDay: groupBy(rows, (r) => istDay(r.rejectedAt)).sort((a, b) => b.name.localeCompare(a.name)),
  };
}
