import type { PaperOrderDto, PaperPositionDto } from '@atp/types';

export interface HoldingRow {
  symbol: string;
  quantity: number;
  average: number;
  price?: number;
  invested: number;
  pnl: number;
  pnlPercent: number;
  stop?: number;
  target?: number;
  product?: 'NRML' | 'MIS';
  /** Loss if the stop is hit, and gain if the target is, measured from the average cost. */
  risk?: number;
  reward?: number;
}

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** Open positions with their price now and the protection set by the latest buy of each. */
export function holdingRows(
  positions: PaperPositionDto[],
  orders: PaperOrderDto[],
  priceOf: (symbol: string) => number | undefined,
): HoldingRow[] {
  const latestBuy = new Map<string, PaperOrderDto>();
  for (const o of [...orders].sort((a, b) => (a.filledAt ?? a.createdAt).localeCompare(b.filledAt ?? b.createdAt))) {
    if (o.side === 'BUY' && o.status === 'FILLED') latestBuy.set(o.symbol, o);
  }
  return positions
    .filter((p) => p.quantity > 0)
    .map((p) => {
      const price = p.lastPrice ?? priceOf(p.symbol);
      // The server's market value counts only the margin a future ties up.
      const invested =
        p.marketValue !== undefined && p.lastPrice !== undefined
          ? round2(p.marketValue - (p.lastPrice - p.averagePrice) * p.quantity)
          : round2(p.averagePrice * p.quantity);
      const pnl = price === undefined ? 0 : round2((price - p.averagePrice) * p.quantity);
      const buy = latestBuy.get(p.symbol);
      const stop = buy?.stopLoss;
      const target = buy?.targetPrice;
      return {
        symbol: p.symbol,
        quantity: p.quantity,
        average: p.averagePrice,
        price,
        invested,
        pnl,
        pnlPercent: invested > 0 ? round2((pnl / invested) * 100) : 0,
        stop,
        target,
        product: buy?.product,
        risk: stop === undefined ? undefined : round2(Math.max(0, p.averagePrice - stop) * p.quantity),
        reward: target === undefined ? undefined : round2(Math.max(0, target - p.averagePrice) * p.quantity),
      };
    });
}
