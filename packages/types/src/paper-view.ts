/** Turns raw paper orders into the positions and round trips a person can read. Pure, no I/O. */
import type { PaperEntryReason, PaperOrderDto } from './phase3';
import { SetupDirection } from './trading';

/**
 * A share price this far under the stop is almost always a split or bonus that changed the share count, not a
 * fall anyone could have traded. Smaller ratios (such as a 1 for 5 bonus) cannot be told apart from a fall.
 */
export function looksLikeCorporateAction(price: number, stopLoss: number): boolean {
  return price > 0 && price < stopLoss * 0.7;
}

export interface PaperHolding {
  symbol: string;
  quantity: number;
  averagePrice: number;
  openedAt: string;
  /** Charges already paid to buy the quantity still held. */
  buyCharges: number;
  stopLoss?: number;
  targetPrice?: number;
  trailingSl?: boolean;
  why?: PaperEntryReason;
}

export interface PaperRoundTrip {
  id: string;
  symbol: string;
  quantity: number;
  buyPrice: number;
  sellPrice: number;
  boughtAt: string;
  soldAt: string;
  charges: number;
  /** After charges on both sides. */
  pnl: number;
  /** pnl as a percentage of quantity x buy price. */
  pnlPercent: number;
  exitReason?: string;
  why?: PaperEntryReason;
}

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export function pairPaperTrades(orders: PaperOrderDto[]): { holdings: PaperHolding[]; closed: PaperRoundTrip[] } {
  const open = new Map<string, PaperHolding>();
  const closed: PaperRoundTrip[] = [];
  const filled = orders.filter((o) => o.status === 'FILLED').sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  for (const o of filled) {
    const price = o.fillPrice ?? o.requestedPrice;
    const held = open.get(o.symbol);
    if (o.side === SetupDirection.BUY) {
      const quantity = (held?.quantity ?? 0) + o.quantity;
      const cost = (held ? held.quantity * held.averagePrice : 0) + o.quantity * price;
      open.set(o.symbol, {
        symbol: o.symbol,
        quantity,
        averagePrice: cost / quantity,
        openedAt: held?.openedAt ?? o.createdAt,
        buyCharges: (held?.buyCharges ?? 0) + o.charges,
        stopLoss: o.stopLoss ?? held?.stopLoss,
        targetPrice: o.targetPrice ?? held?.targetPrice,
        trailingSl: o.trailingSl ?? held?.trailingSl,
        why: o.why ?? held?.why,
      });
      continue;
    }
    if (!held) continue;
    const quantity = Math.min(o.quantity, held.quantity);
    const share = quantity / held.quantity;
    const charges = round2(held.buyCharges * share + o.charges);
    const pnl = round2((price - held.averagePrice) * quantity - charges);
    closed.push({
      id: o.id,
      symbol: o.symbol,
      quantity,
      buyPrice: round2(held.averagePrice),
      sellPrice: price,
      boughtAt: held.openedAt,
      soldAt: o.createdAt,
      charges,
      pnl,
      pnlPercent: round2((pnl / (held.averagePrice * quantity)) * 100),
      exitReason: o.exitReason,
      why: held.why,
    });
    if (held.quantity - quantity <= 0) open.delete(o.symbol);
    else open.set(o.symbol, { ...held, quantity: held.quantity - quantity, buyCharges: held.buyCharges * (1 - share) });
  }

  return {
    holdings: [...open.values()].map((h) => ({ ...h, averagePrice: round2(h.averagePrice), buyCharges: round2(h.buyCharges) })),
    closed: closed.reverse(),
  };
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** Indices whose options and futures can be paper traded. */
export const PAPER_INDICES = ['NIFTY', 'BANKNIFTY', 'FINNIFTY', 'MIDCPNIFTY'] as const;
export type PaperIndex = (typeof PAPER_INDICES)[number];

const CONTRACT = new RegExp(`^(${PAPER_INDICES.join('|')})-(\\d{4})(\\d{2})(\\d{2})-(?:(\\d+)-(CE|PE)|FUT)$`);

/** "BANKNIFTY-20270125-63200-CE" reads as "BANKNIFTY 63200 Call · expiry 25 Jan 2027". */
export function paperSymbolLabel(symbol: string): string {
  const m = CONTRACT.exec(symbol);
  if (!m) return symbol;
  const [, name, year, month, day, strike, type] = m;
  const what = type ? `${strike} ${type === 'CE' ? 'Call' : 'Put'}` : 'Future';
  return `${name} ${what} · expiry ${Number(day)} ${MONTHS[Number(month) - 1]} ${year}`;
}

const EXIT_REASONS: Record<string, string> = {
  AI_STOP_LOSS_HIT: 'Stop loss hit',
  AI_TRAILING_SL_HIT: 'Trailing stop hit (price fell back after rising)',
  AI_TARGET_BOOKED: 'Target reached, profit booked',
  STRATEGY_EXIT: 'Strategy exit rule',
  EXPIRY_SQUARE_OFF: 'Contract expiry',
  DAY_END_EXIT: 'Sold for the day at 15:15',
  MARGIN_SHORTFALL: 'Not enough margin left for the future',
};

export function paperExitText(reason?: string): string {
  if (!reason) return 'Sold by you';
  return EXIT_REASONS[reason] ?? reason.replace(/_/g, ' ').toLowerCase();
}
