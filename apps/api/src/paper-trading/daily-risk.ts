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
