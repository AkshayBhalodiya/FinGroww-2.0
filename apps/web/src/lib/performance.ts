import type { PaperAccountDto, PaperClosedTradeDto } from '@atp/types';

export type Period = 'TODAY' | '7D' | '30D' | 'ALL';

const IST_OFFSET_MS = 5.5 * 60 * 60_000;
const DAY_MS = 86_400_000;

/** The instant shifted so that its UTC fields read as Indian time. */
const ist = (iso: string | Date) => new Date(new Date(iso).getTime() + IST_OFFSET_MS);
const istDay = (iso: string | Date) => ist(iso).toISOString().slice(0, 10);
const sum = (list: PaperClosedTradeDto[], key: 'netPnl' | 'grossPnl' | 'charges') => list.reduce((total, t) => total + t[key], 0);
const holdMinutes = (list: PaperClosedTradeDto[]) =>
  list.length ? Math.round(list.reduce((total, t) => total + (Date.parse(t.closedAt) - Date.parse(t.openedAt)), 0) / list.length / 60_000) : 0;

export function inPeriod<T extends { closedAt: string }>(trades: T[], period: Period, now = new Date()): T[] {
  if (period === 'ALL') return trades;
  if (period === 'TODAY') return trades.filter((t) => istDay(t.closedAt) === istDay(now));
  const cutoff = now.getTime() - (period === '7D' ? 7 : 30) * DAY_MS;
  return trades.filter((t) => Date.parse(t.closedAt) >= cutoff);
}

export function byClose(trades: PaperClosedTradeDto[]): PaperClosedTradeDto[] {
  return [...trades].sort((a, b) => Date.parse(a.closedAt) - Date.parse(b.closedAt));
}

export function stats(trades: PaperClosedTradeDto[]) {
  const ordered = byClose(trades);
  const wins = ordered.filter((t) => t.netPnl > 0);
  const losses = ordered.filter((t) => t.netPnl <= 0);
  const won = sum(wins, 'netPnl');
  const lost = Math.abs(sum(losses, 'netPnl'));
  const netPnl = sum(ordered, 'netPnl');

  let total = 0;
  let peak = 0;
  let maxDrawdown = 0;
  const curve = ordered.map((t) => {
    total += t.netPnl;
    peak = Math.max(peak, total);
    maxDrawdown = Math.max(maxDrawdown, peak - total);
    return { at: t.closedAt, symbol: t.symbol, pnl: t.netPnl, total, drawdown: peak - total };
  });

  const last = ordered[ordered.length - 1];
  let run = 0;
  for (let i = ordered.length - 1; i >= 0 && ordered[i].netPnl > 0 === last.netPnl > 0; i--) run++;

  return {
    trades: ordered.length,
    wins: wins.length,
    losses: losses.length,
    winRate: ordered.length ? (wins.length / ordered.length) * 100 : 0,
    netPnl,
    grossPnl: sum(ordered, 'grossPnl'),
    charges: sum(ordered, 'charges'),
    profitFactor: lost > 0 ? won / lost : null,
    expectancy: ordered.length ? netPnl / ordered.length : 0,
    avgWin: wins.length ? won / wins.length : 0,
    avgLoss: losses.length ? lost / losses.length : 0,
    maxDrawdown,
    best: ordered.length ? Math.max(...ordered.map((t) => t.netPnl)) : 0,
    worst: ordered.length ? Math.min(...ordered.map((t) => t.netPnl)) : 0,
    streak: last ? `${last.netPnl > 0 ? 'W' : 'L'}${run}` : '—',
    holdWinMinutes: holdMinutes(wins),
    holdLossMinutes: holdMinutes(losses),
    curve,
  };
}

/** Session slots in minutes from midnight IST. */
const SLOTS: Array<[string, number, number]> = [
  ['09:15–10:00', 555, 600],
  ['10:00–11:00', 600, 660],
  ['11:00–12:00', 660, 720],
  ['12:00–13:00', 720, 780],
  ['13:00–14:00', 780, 840],
  ['14:00–15:30', 840, 931],
];

/** Results by the time of day the position was opened; slots without trades are left out. */
export function byEntryHour(trades: PaperClosedTradeDto[]) {
  const slotOf = (t: PaperClosedTradeDto) => {
    const d = ist(t.openedAt);
    const minute = d.getUTCHours() * 60 + d.getUTCMinutes();
    return SLOTS.find(([, from, to]) => minute >= from && minute < to)?.[0] ?? 'Other';
  };
  return [...SLOTS.map(([label]) => label), 'Other']
    .map((label) => {
      const list = trades.filter((t) => slotOf(t) === label);
      return { label, trades: list.length, wins: list.filter((t) => t.netPnl > 0).length, netPnl: sum(list, 'netPnl') };
    })
    .filter((s) => s.trades > 0);
}

/** Net result of each week, keyed by its Monday (IST), oldest first. */
export function byWeek(trades: PaperClosedTradeDto[]) {
  const weeks = new Map<string, { week: string; trades: number; netPnl: number }>();
  for (const t of byClose(trades)) {
    const d = ist(t.closedAt);
    const week = new Date(d.getTime() - ((d.getUTCDay() + 6) % 7) * DAY_MS).toISOString().slice(0, 10);
    const entry = weeks.get(week) ?? { week, trades: 0, netPnl: 0 };
    entry.trades++;
    entry.netPnl += t.netPnl;
    weeks.set(week, entry);
  }
  return [...weeks.values()];
}

/** The part of the app a trade was bought by. */
export const SERVICES = ['AI - Radar', 'AI - ZTH', 'AI - Wealth', 'ComeBack', 'Pasted tip', 'Manual'] as const;
export type Service = (typeof SERVICES)[number];

export function serviceOf(trade: Pick<PaperClosedTradeDto, 'strategy'>): Service {
  const { strategy } = trade;
  if (strategy === 'AI - ZTH' || strategy === 'AI - Wealth' || strategy === 'Pasted tip') return strategy;
  if (strategy.startsWith('ComeBack')) return 'ComeBack';
  // A trade with no strategy of its own is named Manual or Auto-trade; every other name comes from the scanner or the lab.
  return strategy === 'Manual' ? 'Manual' : 'AI - Radar';
}

/** The money a service is measured against: the desk's own cap where one is set, else the starting cash. */
export function serviceCapital(service: Service, accounts: PaperAccountDto[]): { amount: number; capped: boolean } {
  let capped = false;
  const amount = accounts.reduce((total, a) => {
    const cap = service === 'AI - ZTH' ? a.indexDesk?.capitalCap : service === 'ComeBack' ? a.comeBackDesk?.capitalCap : 0;
    if (cap) capped = true;
    return total + (cap || a.initialBalance);
  }, 0);
  return { amount, capped };
}

export function groupTrades(trades: PaperClosedTradeDto[], key: 'strategy' | 'exit' | 'instrument') {
  const groups = new Map<string, PaperClosedTradeDto[]>();
  for (const t of trades) groups.set(t[key], [...(groups.get(t[key]) ?? []), t]);
  return [...groups].map(([name, list]) => ({ key: name, ...stats(list) })).sort((a, b) => b.netPnl - a.netPnl);
}
