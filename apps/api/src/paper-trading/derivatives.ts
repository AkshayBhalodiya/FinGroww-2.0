/**
 * Index option and future contracts for paper trading. Pure rules, no I/O.
 *
 * Yahoo has no NSE option or futures prices, so these are MODEL prices: Black-Scholes (options) and cost of
 * carry (futures) from the index spot and India VIX. They are estimates, not traded market prices.
 */
import { PAPER_INDICES, PaperIndex } from '@atp/types';
import { getNseMarketSession } from '../market-data/nse-market-hours';

export type Underlying = PaperIndex;
export type OptionKind = 'CE' | 'PE';

/** NSE circular FAOP70616 (lots from late 2025). Weekly expiries exist for NIFTY only; all expire on Tuesday. */
export const INDEX_CONTRACTS: Record<Underlying, { lotSize: number; strikeStep: number; weekly: boolean }> = {
  NIFTY: { lotSize: 65, strikeStep: 50, weekly: true },
  BANKNIFTY: { lotSize: 30, strikeStep: 100, weekly: false },
  FINNIFTY: { lotSize: 60, strikeStep: 50, weekly: false },
  MIDCPNIFTY: { lotSize: 120, strikeStep: 25, weekly: false },
};

const RISK_FREE_RATE = 0.065;
export const DEFAULT_VIX = 14;
export const FUTURE_MARGIN_RATE = 0.15;
const MAX_STRIKE_DISTANCE = 0.2;
const IST_OFFSET_MS = 5.5 * 60 * 60_000;
const DAY_MS = 86_400_000;

export type Contract =
  | { kind: 'OPTION'; underlying: Underlying; expiry: string; strike: number; optionType: OptionKind }
  | { kind: 'FUTURE'; underlying: Underlying; expiry: string };

const SYMBOL = new RegExp(`^(${PAPER_INDICES.join('|')})-(\\d{4})(\\d{2})(\\d{2})-(?:(\\d+)-(CE|PE)|FUT)$`);

/** `NIFTY-20270105-24500-CE` or `NIFTY-20270126-FUT`; null for anything else (a stock symbol). */
export function parseContract(symbol: string): Contract | null {
  const m = SYMBOL.exec(symbol.toUpperCase().trim());
  if (!m) return null;
  const underlying = m[1] as Underlying;
  const expiry = `${m[2]}-${m[3]}-${m[4]}`;
  return m[5]
    ? { kind: 'OPTION', underlying, expiry, strike: Number(m[5]), optionType: m[6] as OptionKind }
    : { kind: 'FUTURE', underlying, expiry };
}

export function contractSymbol(c: Contract): string {
  const base = `${c.underlying}-${c.expiry.replace(/-/g, '')}`;
  return c.kind === 'OPTION' ? `${base}-${c.strike}-${c.optionType}` : `${base}-FUT`;
}

export function istDateOf(time: Date): string {
  return new Date(time.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

function atIst(date: string, hhmm: string): Date {
  return new Date(`${date}T${hhmm}:00+05:30`);
}

/** The Tuesday itself, or the previous trading day when it is a holiday. */
function tradingExpiry(tuesday: Date): string {
  let t = tuesday.getTime();
  for (;;) {
    const date = new Date(t).toISOString().slice(0, 10);
    const session = getNseMarketSession(atIst(date, '12:00'));
    if (session.open) return date;
    t -= DAY_MS;
  }
}

/** Upcoming expiry dates, soonest first, including today until the day ends. */
export function expiryDates(underlying: Underlying, kind: Contract['kind'], now: Date, count = 3): string[] {
  const today = istDateOf(now);
  const monthlyOnly = kind === 'FUTURE' || !INDEX_CONTRACTS[underlying].weekly;
  const dates: string[] = [];
  const cursor = new Date(`${today}T00:00:00Z`);
  while (cursor.getUTCDay() !== 2) cursor.setUTCDate(cursor.getUTCDate() + 1);
  while (dates.length < count) {
    const lastOfMonth = new Date(cursor.getTime() + 7 * DAY_MS).getUTCMonth() !== cursor.getUTCMonth();
    if (!monthlyOnly || lastOfMonth) {
      const expiry = tradingExpiry(cursor);
      if (expiry >= today) dates.push(expiry);
    }
    cursor.setUTCDate(cursor.getUTCDate() + 7);
  }
  return dates;
}

/** Positions are closed from 15:15 IST on expiry day, and at any time after it. */
export function dueForExpiryExit(c: Contract, now: Date): boolean {
  return now.getTime() >= atIst(c.expiry, '15:15').getTime();
}

/** Why a new BUY of this contract is refused, or null when it is acceptable. */
export function contractProblem(c: Contract, quantity: number, spot: number, now: Date): string | null {
  const { lotSize, strikeStep } = INDEX_CONTRACTS[c.underlying];
  if (quantity % lotSize !== 0) return `${c.underlying} trades in lots of ${lotSize}`;
  if (!expiryDates(c.underlying, c.kind, now, 6).includes(c.expiry)) return `${c.expiry} is not an upcoming expiry`;
  if (dueForExpiryExit(c, now)) return 'This contract expires today and is closed for new buys';
  if (c.kind === 'OPTION') {
    if (c.strike % strikeStep !== 0) return `${c.underlying} strikes are multiples of ${strikeStep}`;
    if (Math.abs(c.strike / spot - 1) > MAX_STRIKE_DISTANCE) return 'Strike is too far from the index level';
  }
  return null;
}

function normCdf(x: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const poly = t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  const tail = (Math.exp(-0.5 * x * x) / Math.sqrt(2 * Math.PI)) * poly;
  return x >= 0 ? 1 - tail : tail;
}

function toTick(price: number): number {
  return Math.max(0.05, Math.round(price * 20) / 20);
}

/** Model price of one unit at `now`, given the index level and India VIX. */
export function modelPrice(c: Contract, spot: number, vix: number, now: Date): number {
  const years = Math.max(0, atIst(c.expiry, '15:30').getTime() - now.getTime()) / (365 * DAY_MS);
  if (c.kind === 'FUTURE') return toTick(spot * Math.exp(RISK_FREE_RATE * years));
  const call = c.optionType === 'CE';
  if (years === 0) return toTick(Math.max(0, call ? spot - c.strike : c.strike - spot));
  const sigma = vix / 100;
  const d1 = (Math.log(spot / c.strike) + (RISK_FREE_RATE + (sigma * sigma) / 2) * years) / (sigma * Math.sqrt(years));
  const d2 = d1 - sigma * Math.sqrt(years);
  const pvStrike = c.strike * Math.exp(-RISK_FREE_RATE * years);
  return toTick(call ? spot * normCdf(d1) - pvStrike * normCdf(d2) : pvStrike * normCdf(-d2) - spot * normCdf(-d1));
}

/** Simulated slippage and charge rates per side; the flat Rs 20 per order applies to all. */
export function costRates(symbol: string): { slippage: number; charge: number } {
  const contract = parseContract(symbol);
  if (contract?.kind === 'OPTION') return { slippage: 0.005, charge: 0.001 };
  if (contract?.kind === 'FUTURE') return { slippage: 0.0002, charge: 0.0003 };
  return { slippage: 0.0005, charge: 0.0003 };
}

/** Cash tied up by a position at cost: futures block margin, everything else is paid in full. */
export function investedValue(symbol: string, quantity: number, averagePrice: number, marginRate = FUTURE_MARGIN_RATE): number {
  const rate = parseContract(symbol)?.kind === 'FUTURE' ? marginRate : 1;
  return Math.round(quantity * averagePrice * rate * 100) / 100;
}

export type DerivativePlan =
  | { ok: true; quantity: number; stopLoss: number; target: number }
  | { ok: false; reason: string };

/** Share of the premium an auto option buy may lose, and its reward target. */
export const OPTION_STOP = 0.3;
export const OPTION_TARGET = 0.45;
const MAX_CAPITAL_FRACTION = 0.25;

/**
 * Whole lots within 25% of equity and the available cash. RISK sizing also keeps the loss at the stop inside the
 * per-trade risk budget. BALANCE sizing takes one lot even above 25% when the cash covers it.
 * `stopLoss` and `target` are prices of the contract itself.
 */
export function planDerivative(input: {
  symbol: string;
  price: number;
  stopLoss: number;
  target: number;
  equity: number;
  availableCash: number;
  riskPercent: number;
  sizing?: 'BALANCE' | 'RISK';
  /** The user's futures margin rate; unset uses the built-in one. */
  marginRate?: number;
}): DerivativePlan {
  const { symbol, price, stopLoss, target, equity, availableCash, riskPercent, sizing = 'RISK', marginRate } = input;
  const contract = parseContract(symbol);
  if (!contract) return { ok: false, reason: 'Not a derivative contract' };
  if (!(stopLoss > 0 && stopLoss < price && target > price)) return { ok: false, reason: 'Stop or target is already crossed' };

  const { lotSize } = INDEX_CONTRACTS[contract.underlying];
  const { slippage, charge } = costRates(symbol);
  const lossPerLot = lotSize * (price - stopLoss + 2 * price * (slippage + charge));
  const capitalPerLot = investedValue(symbol, lotSize, price * (1 + slippage), marginRate) + lotSize * price * charge;
  const budget = (equity * riskPercent) / 100;
  const byCash = Math.floor((availableCash - 20) / capitalPerLot);
  const byCap = Math.floor((equity * MAX_CAPITAL_FRACTION) / capitalPerLot);
  const lots =
    sizing === 'BALANCE' ? Math.min(Math.max(byCap, 1), byCash) : Math.min(Math.floor((budget - 40) / lossPerLot), byCap, byCash);
  if (lots < 1) {
    if (sizing === 'BALANCE') {
      return { ok: false, reason: `1 lot needs ₹${Math.round(capitalPerLot)}; available balance is ₹${Math.round(availableCash)}` };
    }
    return {
      ok: false,
      reason: `1 lot risks ₹${Math.round(lossPerLot + 40)} and needs ₹${Math.round(capitalPerLot)}; risk budget is ₹${Math.round(budget)}`,
    };
  }
  return { ok: true, quantity: lots * lotSize, stopLoss: toTick(stopLoss), target: toTick(target) };
}
