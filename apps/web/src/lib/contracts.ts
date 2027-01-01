import { isLiveChain } from '@atp/types';
import type { OptionChainSnapshotDto } from '@atp/types';

export interface ContractSet {
  underlying: string;
  atmStrike: number;
  strikeStep: number;
  lotSize: number;
  optionExpiries: string[];
  futureExpiries: string[];
}

export type ContractType = 'ALL' | 'FUT' | 'CE' | 'PE';

export interface ContractRow {
  symbol: string;
  underlying: string;
  expiry: string;
  type: Exclude<ContractType, 'ALL'>;
  strike?: number;
  lotSize: number;
}

/** Strikes listed on each side of the at-the-money one. */
const STRIKES_EACH_SIDE = 5;

/** Futures for every expiry, then calls and puts around the money for one option expiry. */
export function contractRows(set: ContractSet, optionExpiry: string, type: ContractType, strikeSearch: string): ContractRow[] {
  const { underlying, lotSize } = set;
  const symbol = (expiry: string, tail: string) => `${underlying}-${expiry.replace(/-/g, '')}-${tail}`;
  const rows: ContractRow[] = set.futureExpiries.map((expiry) => ({
    symbol: symbol(expiry, 'FUT'), underlying, expiry, type: 'FUT', lotSize,
  }));
  for (let i = -STRIKES_EACH_SIDE; i <= STRIKES_EACH_SIDE; i++) {
    const strike = set.atmStrike + i * set.strikeStep;
    for (const side of ['CE', 'PE'] as const) {
      rows.push({ symbol: symbol(optionExpiry, `${strike}-${side}`), underlying, expiry: optionExpiry, type: side, strike, lotSize });
    }
  }
  const wanted = strikeSearch.trim();
  return rows.filter((r) => (type === 'ALL' || r.type === type) && (!wanted || String(r.strike ?? '').includes(wanted)));
}

export interface ContractPrice {
  price: number;
  changePercent?: number;
}

/** Prices of the listed options, from an exchange chain of that expiry only; modelled chains are left out. */
export function chainPrices(chain: OptionChainSnapshotDto | null, set: ContractSet, expiry: string): Record<string, ContractPrice> {
  if (!chain || !isLiveChain(chain.source) || chain.underlying !== set.underlying || chain.expiry.slice(0, 10) !== expiry) return {};
  const byStrike = new Map(chain.strikes.map((row) => [row.strike, row]));
  const out: Record<string, ContractPrice> = {};
  for (const row of contractRows(set, expiry, 'ALL', '')) {
    if (row.type === 'FUT') continue;
    const quote = byStrike.get(row.strike!)?.[row.type === 'CE' ? 'ce' : 'pe'];
    if (quote && quote.ltp > 0) out[row.symbol] = { price: quote.ltp, changePercent: quote.changePercent };
  }
  return out;
}

/** Splits an option chain filter such as "25100 CE" into the strike digits and the side. */
export function parseChainFilter(query: string): { strike: string; side: 'CE' | 'PE' | null } {
  const side = /(CE|PE)/i.exec(query)?.[1]?.toUpperCase() as 'CE' | 'PE' | undefined;
  return { strike: query.replace(/\D/g, ''), side: side ?? null };
}
