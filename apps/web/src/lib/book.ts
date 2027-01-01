import type { PaperAccountDto, PaperClosedTradeDto, PaperOrderDto } from '@atp/types';
import { apiClient } from './api';
import { HoldingRow, holdingRows } from './holdings';

/** One portfolio's open positions, orders and closed trades. */
export interface Book {
  account: PaperAccountDto;
  rows: HoldingRow[];
  orders: PaperOrderDto[];
  closed: PaperClosedTradeDto[];
}

export async function loadBook(account: PaperAccountDto): Promise<Book> {
  const [positions, orders, performance] = await Promise.all([
    apiClient.listPaperPositions(account.id),
    apiClient.listPaperOrders(account.id),
    apiClient.getPaperPerformance(account.id),
  ]);
  const unpriced = positions.data.filter((p) => p.quantity > 0 && p.lastPrice === undefined);
  const quotes = await Promise.all(
    unpriced.map((p) => apiClient.getPaperQuote(p.symbol).then((r) => [p.symbol, r.data.price] as const).catch(() => null)),
  );
  const prices = new Map(quotes.filter((q): q is readonly [string, number] => q !== null));
  return { account, orders: orders.data, closed: performance.data.trades, rows: holdingRows(positions.data, orders.data, (s) => prices.get(s)) };
}
