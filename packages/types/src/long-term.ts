import type { LongTermPickDto } from './phase2';

export type PlanStyle = 'CONSERVATIVE' | 'BALANCED' | 'GROWTH';
type Candidate = Pick<LongTermPickDto, 'symbol' | 'score' | 'lastPrice' | 'capBand' | 'nifty50'>;

const paise = (n: number) => Math.round(n * 100) / 100;

/**
 * Splits money equally over the best scored stocks the style allows, in whole shares, with no stock over
 * `maxPct` of it. A stock too dear for its share of the money is passed over.
 */
export function planPortfolio<T extends Candidate>(
  picks: T[],
  { capital, maxPct, style }: { capital: number; maxPct: number; style: PlanStyle },
): { rows: Array<T & { quantity: number; amount: number }>; invested: number; left: number } {
  const rows: Array<T & { quantity: number; amount: number }> = [];
  if (!(capital > 0) || !(maxPct > 0)) return { rows, invested: 0, left: 0 };
  const count = Math.ceil(100 / Math.min(100, maxPct));
  const each = capital / count;
  const allowed = (p: T) => {
    if (style === 'GROWTH') return true;
    // A NIFTY 50 name is large even when the size lists could not be read.
    const size = p.capBand ?? (p.nifty50 ? 'LARGE' : null);
    return size === 'LARGE' || (style === 'BALANCED' && size === 'MID');
  };
  for (const pick of [...picks].filter(allowed).sort((a, b) => b.score - a.score)) {
    if (rows.length === count) break;
    const quantity = Math.floor(each / pick.lastPrice);
    if (quantity >= 1) rows.push({ ...pick, quantity, amount: paise(quantity * pick.lastPrice) });
  }
  const invested = paise(rows.reduce((total, r) => total + r.amount, 0));
  return { rows, invested, left: paise(capital - invested) };
}

/** What a one-time and a monthly amount grow to at a yearly rate the user assumes, compounded monthly. */
export function futureValue({ monthly, lumpsum, years, rate }: { monthly: number; lumpsum: number; years: number; rate: number }): number {
  const months = years * 12;
  const r = rate / 100 / 12;
  const fromMonthly = r > 0 ? monthly * (((1 + r) ** months - 1) / r) * (1 + r) : monthly * months;
  return paise(fromMonthly + lumpsum * (1 + r) ** months);
}
