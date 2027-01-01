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
  /** Where the latest buy came from, as the server names it. */
  source: string;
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
        source: buy?.source ?? 'Manual',
        risk: stop === undefined ? undefined : round2(Math.max(0, p.averagePrice - stop) * p.quantity),
        reward: target === undefined ? undefined : round2(Math.max(0, target - p.averagePrice) * p.quantity),
      };
    });
}

/** Money and open result per source, largest holding first. */
export function exposureBySource(rows: HoldingRow[]): Array<{ source: string; positions: number; invested: number; pnl: number; share: number }> {
  const total = rows.reduce((sum, r) => sum + r.invested, 0);
  const groups = new Map<string, { positions: number; invested: number; pnl: number }>();
  for (const r of rows) {
    const g = groups.get(r.source) ?? { positions: 0, invested: 0, pnl: 0 };
    groups.set(r.source, { positions: g.positions + 1, invested: round2(g.invested + r.invested), pnl: round2(g.pnl + r.pnl) });
  }
  return [...groups]
    .map(([source, g]) => ({ source, ...g, share: total > 0 ? round2((g.invested / total) * 100) : 0 }))
    .sort((a, b) => b.invested - a.invested);
}
