import type { OptionChainSnapshotDto, OptionLegQuote } from './phase2';
import { isLiveChain } from './phase3';

export interface OptionSymbolParts {
  underlying: string;
  expiry: string;
  strike: number;
  type: 'CE' | 'PE';
}

/** `NIFTY-20270105-25300-CE` into its parts; null for a future or a share. */
export function parseOptionSymbol(symbol: string): OptionSymbolParts | null {
  const m = /^([A-Z0-9&-]+)-(\d{4})(\d{2})(\d{2})-(\d+(?:\.\d+)?)-(CE|PE)$/.exec(symbol);
  if (!m) return null;
  const [, underlying, year, month, day, strike, type] = m;
  return { underlying, expiry: `${year}-${month}-${day}`, strike: Number(strike), type: type as 'CE' | 'PE' };
}

/** One contract's quote in an exchange chain; a modelled or different chain gives nothing. */
export function contractStats(chain: OptionChainSnapshotDto, contract: OptionSymbolParts): { spot: number; leg: OptionLegQuote } | null {
  if (!isLiveChain(chain.source) || chain.underlying !== contract.underlying || chain.expiry.slice(0, 10) !== contract.expiry) return null;
  const leg = chain.strikes.find((row) => row.strike === contract.strike)?.[contract.type === 'CE' ? 'ce' : 'pe'];
  return leg ? { spot: chain.spotPrice, leg } : null;
}

export function dayRange(bars: Array<{ high: number; low: number }>): { high: number; low: number } | null {
  if (!bars.length) return null;
  return { high: Math.max(...bars.map((b) => b.high)), low: Math.min(...bars.map((b) => b.low)) };
}

/** `NIFTY-20270125-FUT` into its parts; null for anything else. */
export function parseFutureSymbol(symbol: string): { underlying: string; expiry: string } | null {
  const m = /^([A-Z0-9&-]+)-(\d{4})(\d{2})(\d{2})-FUT$/.exec(symbol);
  return m ? { underlying: m[1]!, expiry: `${m[2]}-${m[3]}-${m[4]}` } : null;
}

/** Whole days from today's date in India to the expiry date; 0 on and after it. */
export function daysToExpiry(expiry: string, now: Date): number {
  const today = new Date(now.getTime() + 5.5 * 3_600_000).toISOString().slice(0, 10);
  return Math.max(0, Math.round((Date.parse(expiry) - Date.parse(today)) / 86_400_000));
}
