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
