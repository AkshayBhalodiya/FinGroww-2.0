import { SetupDirection } from '@atp/types';

export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export interface Fill {
  slippage: number;
  fillPrice: number;
  charges: number;
  cashDelta: number;
}

/**
 * Simulated fill. Rules are fixed by the plan (decision D1):
 * slippage 5 bps against the trader; charges = flat Rs 20 + 0.03% of turnover.
 */
export function computeFill(side: SetupDirection, requestedPrice: number, quantity: number): Fill {
  const slippage = round2(requestedPrice * 0.0005);
  const fillPrice = side === SetupDirection.BUY ? round2(requestedPrice + slippage) : round2(requestedPrice - slippage);
  const turnover = round2(fillPrice * quantity);
  const charges = round2(20 + turnover * 0.0003);
  const cashDelta = side === SetupDirection.BUY ? round2(-(turnover + charges)) : round2(turnover - charges);
  return { slippage, fillPrice, charges, cashDelta };
}

/** Expected cash balance: initial balance plus every ledger cash delta. */
export function reconcileAccount(initialBalance: number, ledgerCashDeltas: number[]): number {
  return round2(ledgerCashDeltas.reduce((total, delta) => total + delta, initialBalance));
}

/** Units that can still be sold: holdings minus units already reserved by pending SELL orders. */
export function availableQuantity(filledQty: number, pendingSellQty: number): number {
  return Math.max(0, filledQty - pendingSellQty);
}
