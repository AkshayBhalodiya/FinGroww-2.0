import { SetupDirection } from '@atp/types';

/** A filled order as the daily risk check reads it. */
export interface RiskFill {
  symbol: string;
  side: string;
  quantity: number;
  fillPrice?: number | null;
  requestedPrice: number;
  createdAt: Date;
}

const IST_OFFSET_MS = (5 * 60 + 30) * 60_000;
const DAY_MS = 86_400_000;

/** Start of the current IST calendar day, returned as the matching UTC instant. */
export function istDayStart(now: Date): Date {
  const shifted = now.getTime() + IST_OFFSET_MS;
  return new Date(Math.floor(shifted / DAY_MS) * DAY_MS - IST_OFFSET_MS);
}

/** The ComeBack desk is intraday: what it bought is sold from 15:15 IST, and nothing new is bought after. */
export const DESK_SQUARE_OFF_DEFAULT = '15:15';
export const isDeskOrder = (clientOrderId?: string): boolean => clientOrderId?.startsWith('cb-') ?? false;
export const pastDayEnd = (now: Date, time: string = DESK_SQUARE_OFF_DEFAULT): boolean => pastSquareOff(now, time);
/** A desk buy from an earlier day is overdue at any time, for instance when the server was down at the close. */
export const dueForDayEndExit = (buy: { clientOrderId?: string; createdAt: Date }, now: Date, time?: string): boolean =>
  isDeskOrder(buy.clientOrderId) && (pastDayEnd(now, time) || buy.createdAt < istDayStart(now));

/** Intraday (MIS) positions are sold from this IST time, unless the user chose an earlier one. */
export const SQUARE_OFF_DEFAULT = '15:20';
export const pastSquareOff = (now: Date, time: string = SQUARE_OFF_DEFAULT): boolean => {
  const [hours, minutes] = time.split(':').map(Number);
  return now.getTime() - istDayStart(now).getTime() >= (hours * 60 + minutes) * 60_000;
};

/**
 * How much of one symbol must be squared off now: everything still held intraday from the square-off time, and
 * before that time only what an earlier day left over. A sale not marked intraday takes delivery shares first.
 */
export function intradayDue(
  fills: Array<{ side: string; quantity: number; product?: 'NRML' | 'MIS'; createdAt: Date; filledAt?: Date }>,
  now: Date,
  time?: string,
): number {
  const today = istDayStart(now).getTime();
  const at = (f: { createdAt: Date; filledAt?: Date }) => (f.filledAt ?? f.createdAt).getTime();
  let total = 0;
  let intraday = 0;
  let earlier = 0;
  for (const f of [...fills].sort((a, b) => at(a) - at(b))) {
    if (f.side === SetupDirection.BUY) {
      total += f.quantity;
      if (f.product === 'MIS') {
        intraday += f.quantity;
        if (at(f) < today) earlier += f.quantity;
      }
      continue;
    }
    total = Math.max(0, total - f.quantity);
    if (f.product === 'MIS') {
      intraday = Math.max(0, intraday - f.quantity);
      earlier = Math.max(0, earlier - f.quantity);
    }
    intraday = Math.min(intraday, total);
    earlier = Math.min(earlier, intraday);
  }
  return pastSquareOff(now, time) ? intraday : earlier;
}

/** Realised loss on SELL fills since IST midnight, measured against average cost of the fills before them. */
export function realisedLossToday(fills: RiskFill[], now: Date): number {
  const start = istDayStart(now).getTime();
  const ordered = [...fills].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  const held = new Map<string, { qty: number; avg: number }>();
  let loss = 0;
  for (const f of ordered) {
    const price = f.fillPrice ?? f.requestedPrice;
    const pos = held.get(f.symbol) ?? { qty: 0, avg: 0 };
    if (f.side === SetupDirection.BUY) {
      const newQty = pos.qty + f.quantity;
      pos.avg = newQty > 0 ? (pos.qty * pos.avg + f.quantity * price) / newQty : 0;
      pos.qty = newQty;
    } else {
      if (f.createdAt.getTime() >= start) loss += Math.max(0, (pos.avg - price) * f.quantity);
      pos.qty -= f.quantity;
    }
    held.set(f.symbol, pos);
  }
  return Math.round((loss + Number.EPSILON) * 100) / 100;
}
