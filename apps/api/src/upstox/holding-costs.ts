import { ChargeSegment, statutoryCharges } from '../paper-trading/charges';

export interface HeldRow {
  exchange: string;
  symbol: string;
  /** Upstox product code; 'I' is intraday. */
  product?: string;
  quantity: number;
  averagePrice: number | null;
  lastPrice: number | null;
  pnl: number | null;
}

export interface HoldingCosts {
  invested: number | null;
  /** Taxes and exchange fees of the buy and of a sell at the last price. Brokerage is not included. */
  charges: number | null;
  netPnl: number | null;
  breakEven: number | null;
}

const TICK = 0.05;
const paise = (n: number) => Math.round(n * 100) / 100;

/** The rate table the row falls under; null for an exchange whose rates are not known here. */
function segmentOf({ exchange, symbol, product }: HeldRow): ChargeSegment | null {
  if (exchange === 'NSE' || exchange === 'BSE') return product === 'I' ? 'INTRADAY' : 'DELIVERY';
  if (exchange === 'NFO' || exchange === 'BFO') return symbol.endsWith('FUT') ? 'FUTURE' : 'OPTION';
  return null;
}

export function holdingCosts(row: HeldRow): HoldingCosts {
  const { quantity, averagePrice, lastPrice, pnl } = row;
  // A short or closed position has no buy to pay back.
  if (averagePrice === null || quantity <= 0) return { invested: null, charges: null, netPnl: null, breakEven: null };
  const invested = paise(averagePrice * quantity);
  const segment = segmentOf(row);
  if (!segment) return { invested, charges: null, netPnl: null, breakEven: null };

  const bought = statutoryCharges(segment, 'BUY', invested, 0);
  const chargesAt = (price: number) => paise(bought + statutoryCharges(segment, 'SELL', price * quantity, 0));
  const netAt = (price: number) => (price - averagePrice) * quantity - chargesAt(price);

  let breakEven = paise(Math.ceil((averagePrice + chargesAt(averagePrice) / quantity) / TICK) * TICK);
  while (netAt(breakEven) < 0) breakEven = paise(breakEven + TICK);

  if (lastPrice === null) return { invested, charges: null, netPnl: null, breakEven };
  const charges = chargesAt(lastPrice);
  return { invested, charges, netPnl: pnl === null ? null : paise(pnl - charges), breakEven };
}
