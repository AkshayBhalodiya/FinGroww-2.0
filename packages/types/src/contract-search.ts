import { PAPER_INDICES, PaperIndex } from './paper-view';

/** What the paper engine lists for one index. */
export interface ContractSet {
  underlying: string;
  atmStrike: number;
  strikeStep: number;
  lotSize: number;
  optionExpiries: string[];
  futureExpiries: string[];
}

export interface ContractRow {
  symbol: string;
  underlying: string;
  expiry: string;
  type: 'FUT' | 'CE' | 'PE';
  strike?: number;
  lotSize: number;
}

const SIDES: Record<string, 'FUT' | 'CE' | 'PE'> = { FUT: 'FUT', FUTURE: 'FUT', FUTURES: 'FUT', CE: 'CE', CALL: 'CE', PE: 'PE', PUT: 'PE' };

function words(query: string): string[] {
  return query.toUpperCase().replace(/\b(BANK|FIN|MIDCP)\s+NIFTY\b/g, '$1NIFTY').split(/\s+/).filter(Boolean);
}

/**
 * The indices a search is about; empty when it should search shares. A half-typed index name counts only with a
 * strike or side after it, so "bank" still finds bank shares.
 */
export function contractIndices(query: string): PaperIndex[] {
  const tokens = words(query);
  const exact = PAPER_INDICES.filter((i) => tokens.includes(i));
  if (exact.length) return exact;
  if (!tokens.some((t) => /^\d+$/.test(t) || t in SIDES)) return [];
  return PAPER_INDICES.filter((i) => tokens.some((t) => t.length >= 3 && !(t in SIDES) && i.startsWith(t)));
}

/** Contracts matching a search such as "NIFTY 25300 CE" or "banknifty fut", across every listed expiry. */
export function searchContracts(query: string, sets: ContractSet[]): ContractRow[] {
  const wanted: string[] = contractIndices(query);
  const tokens = words(query);
  const strike = Number(tokens.find((t) => /^\d+$/.test(t)) ?? 0);
  const side = tokens.map((t) => SIDES[t]).find(Boolean);

  return sets
    .filter((s) => wanted.includes(s.underlying))
    .flatMap((set) => {
      const { underlying, lotSize } = set;
      const row = (expiry: string, type: ContractRow['type'], at?: number): ContractRow => ({
        symbol: `${underlying}-${expiry.replace(/-/g, '')}-${at ? `${at}-${type}` : 'FUT'}`,
        underlying,
        expiry,
        type,
        strike: at,
        lotSize,
      });
      const options = (expiries: string[], at: number) =>
        expiries.flatMap((e) => (side === 'CE' || side === 'PE' ? [side] : (['CE', 'PE'] as const)).map((s) => row(e, s, at)));
      const futures = set.futureExpiries.map((e) => row(e, 'FUT'));

      if (side === 'FUT') return futures;
      if (strike) return strike % set.strikeStep === 0 ? options(set.optionExpiries, strike) : [];
      if (side) return options(set.optionExpiries, set.atmStrike);
      return [...futures, ...options(set.optionExpiries.slice(0, 1), set.atmStrike)];
    });
}
