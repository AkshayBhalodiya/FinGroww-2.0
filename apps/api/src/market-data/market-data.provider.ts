export const MARKET_DATA_PROVIDER = 'MARKET_DATA_PROVIDER';

/** Labels for the origin of a value. Freshness is decided separately (see quote-freshness.ts). */
export type SourceLabel = 'DEVELOPMENT' | 'SIMULATED';

export interface Quote {
  symbol: string;
  price: number;
  asOf: Date;
  source: string;
  label: SourceLabel;
}

/** One daily bar from a provider. */
export interface ProviderCandle {
  time: Date;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface MarketDataProvider {
  /** Stored with each bar so different providers never mix in the cache. */
  readonly source: string;
  readonly label: SourceLabel;
  /** Returns null when no trustworthy quote is available. Never returns a made-up price. */
  getQuote(symbol: string): Promise<Quote | null>;
  /** Daily bars only in Phase 2. Returns null when unavailable; never fabricates bars. */
  getCandles(symbol: string, interval: '1d', from: Date, to: Date): Promise<ProviderCandle[] | null>;
}
