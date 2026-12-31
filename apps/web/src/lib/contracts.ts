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

/** Splits an option chain filter such as "25100 CE" into the strike digits and the side. */
export function parseChainFilter(query: string): { strike: string; side: 'CE' | 'PE' | null } {
  const side = /(CE|PE)/i.exec(query)?.[1]?.toUpperCase() as 'CE' | 'PE' | undefined;
  return { strike: query.replace(/\D/g, ''), side: side ?? null };
}
