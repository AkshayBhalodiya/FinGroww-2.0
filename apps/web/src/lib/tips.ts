import { parseTip, tipSellQuantity } from '@atp/types';
import type { ParsedTip } from '@atp/types';

export { parseTip, tipSellQuantity };
export type { ParsedTip };

/** Units to trade: as many whole lots as the amount pays for, or 0 when it cannot pay for one. */
export function sizeTip(amount: number, price: number, lotSize: number): number {
  return price > 0 && lotSize > 0 ? Math.floor(amount / (price * lotSize)) * lotSize : 0;
}

/** Limits on buying from tips. 0 means no limit. */
export interface TipLimits {
  maxPrice: number;
  /** "Above X" tips: how far above X may still be paid, in percent. */
  abovePct: number;
  /** Other priced tips: skip when the price is this many percent away from the tip's. */
  offPct: number;
  maxPerDay: number;
  maxOpen: number;
  /** Rupees lost on tip trades today that stops further buying. */
  lossStop: number;
}

export interface TipActivity {
  /** Tip buys placed today. */
  boughtToday: number;
  /** Symbols held or waiting to be bought from a tip. */
  openSymbols: string[];
  /** Today's closed tip trades plus the open ones at the current price. */
  pnlToday: number;
}

const rupees = (n: number) => `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

interface ScoreBook {
  orders: Array<{ symbol: string; side: string; quantity: number; status: string; source?: string; createdAt: string; filledAt?: string }>;
  trades: Array<{ symbol: string; strategy: string; openedAt: string; netPnl: number; invested: number }>;
  positions: Array<{ symbol: string; quantity: number; averagePrice: number; last: number }>;
}

/** The order that opened each position still held, found by replaying the fills. */
function openedBy(orders: ScoreBook['orders']): Map<string, { openedAt: number; source?: string }> {
  const held = new Map<string, { quantity: number; openedAt: number; source?: string }>();
  const at = (o: ScoreBook['orders'][number]) => Date.parse(o.filledAt ?? o.createdAt);
  for (const o of orders.filter((o) => o.status === 'FILLED' || o.status === 'PARTIALLY_FILLED').sort((a, b) => at(a) - at(b))) {
    const position = held.get(o.symbol);
    if (o.side === 'BUY') {
      if (position) position.quantity += o.quantity;
      else held.set(o.symbol, { quantity: o.quantity, openedAt: at(o), source: o.source });
    } else if (position && (position.quantity -= o.quantity) <= 0) held.delete(o.symbol);
  }
  return held;
}

/**
 * How trades opened from a tip did. A trade is one position from its first buy until it is all sold:
 * part sales count towards it, and it is judged only once closed.
 */
export function tipScore(books: ScoreBook[]) {
  let realised = 0;
  let unrealised = 0;
  let open = 0;
  const closed: Array<{ net: number; invested: number }> = [];
  for (const book of books) {
    const opened = openedBy(book.orders);
    for (const p of book.positions) {
      if (p.quantity <= 0 || opened.get(p.symbol)?.source !== 'Pasted tip') continue;
      open++;
      unrealised += (p.last - p.averagePrice) * p.quantity;
    }
    const trades = new Map<string, { net: number; invested: number }>();
    for (const t of book.trades) {
      if (t.strategy !== 'Pasted tip') continue;
      realised += t.netPnl;
      if (opened.get(t.symbol)?.openedAt === Date.parse(t.openedAt)) continue;
      const key = `${t.symbol}|${t.openedAt}`;
      const trade = trades.get(key) ?? { net: 0, invested: 0 };
      trades.set(key, { net: trade.net + t.netPnl, invested: trade.invested + t.invested });
    }
    closed.push(...trades.values());
  }
  const round2 = (n: number) => Math.round(n * 100) / 100;
  return {
    closed: closed.length,
    wins: closed.filter((t) => t.net > 0).length,
    open,
    realised: round2(realised),
    unrealised: round2(unrealised),
    /** Mean of each closed trade's net result over the money it tied up, in percent. */
    avgReturn: closed.length ? round2((closed.reduce((total, t) => total + (t.invested > 0 ? t.net / t.invested : 0), 0) / closed.length) * 100) : null,
  };
}

/** Why the limits stop this buy, or null when they allow it. */
export function riskBlock(limits: TipLimits, tip: ParsedTip, symbol: string, price: number, activity: TipActivity): string | null {
  const off = tip.entry ? ((price - tip.entry) / tip.entry) * 100 : 0;
  if (limits.lossStop > 0 && -activity.pnlToday >= limits.lossStop) return `Tip trades have lost ${rupees(-activity.pnlToday)} today, reaching your daily limit of ${rupees(limits.lossStop)}. No more tip buys until tomorrow.`;
  if (limits.maxPerDay > 0 && activity.boughtToday >= limits.maxPerDay) return `${activity.boughtToday} tip buys placed today, your limit for a day.`;
  if (limits.maxOpen > 0 && activity.openSymbols.length >= limits.maxOpen && !activity.openSymbols.includes(symbol)) return `${activity.openSymbols.length} tip trades are already open or waiting, your limit.`;
  if (limits.maxPrice > 0 && price > limits.maxPrice) return `The price ${rupees(price)} is over your max entry price of ${rupees(limits.maxPrice)}.`;
  if (tip.trigger && limits.abovePct > 0 && off > limits.abovePct) return `The price is ${off.toFixed(1)}% above the tip's trigger, more than the ${limits.abovePct}% you pay.`;
  if (!tip.trigger && limits.offPct > 0 && Math.abs(off) >= limits.offPct) return `The price is ${Math.abs(off).toFixed(1)}% away from the tip's, at or over your ${limits.offPct}% limit.`;
  return null;
}

/**
 * "50, 25": sell half at the first target and a quarter at the second; the rest waits for the last.
 * With keepUnsold, targets with nothing to sell are listed too, for the stop to move at.
 */
export function bookAtOf(percents: string, targets: number[], keepUnsold = false): Array<{ price: number; pct: number }> {
  const pcts = percents.split(',').map((p) => Number(p.trim()));
  let left = 100;
  return [...targets].sort((a, b) => a - b).slice(0, -1).slice(0, 3).flatMap((price, i) => {
    const pct = Math.min(left, pcts[i] > 0 ? pcts[i] : 0);
    if (!pct && !keepUnsold) return [];
    left -= pct;
    return [{ price, pct }];
  });
}
