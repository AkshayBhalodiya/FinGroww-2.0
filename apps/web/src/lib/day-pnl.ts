import type { PaperOrderDto } from '@atp/types';

const istDay = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

/**
 * What one account gained or lost today (IST), after today's charges:
 * value now - value at yesterday's close - cash paid for today's buys + cash received for today's sells.
 * Where yesterday's close is unknown the average cost stands in, and `approximate` is set.
 */
export function dayPnl(
  orders: PaperOrderDto[],
  priceNow: (symbol: string) => number | undefined,
  previousClose: (symbol: string) => number | undefined,
  now = new Date(),
): { amount: number; approximate: boolean } {
  const today = istDay(now);
  const book = new Map<string, { held: number; cost: number; atStart: number; startCost: number; cash: number }>();
  const tradedAt = (o: PaperOrderDto) => o.filledAt ?? o.createdAt;
  const filled = orders.filter((o) => o.status === 'FILLED').sort((a, b) => tradedAt(a).localeCompare(tradedAt(b)));

  for (const o of filled) {
    const b = book.get(o.symbol) ?? { held: 0, cost: 0, atStart: 0, startCost: 0, cash: 0 };
    const price = o.fillPrice ?? o.requestedPrice;
    const sign = o.side === 'BUY' ? 1 : -1;
    const average = b.held > 0 ? b.cost / b.held : price;
    b.held += sign * o.quantity;
    b.cost = sign > 0 ? b.cost + price * o.quantity : Math.max(0, b.held * average);
    if (istDay(new Date(tradedAt(o))) < today) {
      b.atStart = b.held;
      b.startCost = b.cost;
    } else {
      b.cash -= sign * price * o.quantity + o.charges;
    }
    book.set(o.symbol, b);
  }

  let amount = 0;
  let approximate = false;
  for (const [symbol, b] of book) {
    const average = b.held > 0 ? b.cost / b.held : 0;
    amount += b.cash + b.held * (priceNow(symbol) ?? average);
    if (b.atStart > 0) {
      const close = previousClose(symbol);
      if (close === undefined) approximate = true;
      amount -= b.atStart * (close ?? b.startCost / b.atStart);
    }
  }
  return { amount: Math.round(amount * 100) / 100, approximate };
}
