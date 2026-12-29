/** What paper trading did on one day. Pure, so the page and the evening message agree. */
import { pairPaperTrades, PaperRoundTrip } from './paper-view';
import type { PaperOrderDto } from './phase3';
import { SetupDirection } from './trading';

const IST_OFFSET_MS = 5.5 * 60 * 60_000;

export const istDayOf = (iso: string): string => new Date(Date.parse(iso) + IST_OFFSET_MS).toISOString().slice(0, 10);

export interface PaperDay {
  day: string;
  bought: PaperOrderDto[];
  sold: PaperRoundTrip[];
  /** Profit or loss of the trades finished that day, after charges. */
  realised: number;
}

export function paperDay(orders: PaperOrderDto[], day: string): PaperDay {
  const accounts = [...new Set(orders.map((o) => o.accountId))];
  const sold = accounts
    .flatMap((id) => pairPaperTrades(orders.filter((o) => o.accountId === id)).closed)
    .filter((t) => istDayOf(t.soldAt) === day);
  const bought = orders.filter((o) => o.status === 'FILLED' && o.side === SetupDirection.BUY && istDayOf(o.createdAt) === day);
  return { day, bought, sold, realised: Math.round(sold.reduce((sum, t) => sum + t.pnl, 0) * 100) / 100 };
}
