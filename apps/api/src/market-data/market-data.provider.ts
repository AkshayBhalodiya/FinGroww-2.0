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

export type ProviderInterval = '1m' | '5m' | '15m' | '1h' | '1d';

export interface MarketDataProvider {
  /** Stored with each bar so different providers never mix in the cache. */
  readonly source: string;
  readonly label: SourceLabel;
  /** Returns null when no trustworthy quote is available. Never returns a made-up price. */
  getQuote(symbol: string): Promise<Quote | null>;
  /** Intraday & daily bars. Returns null when unavailable; never fabricates bars. */
  getCandles(symbol: string, interval: ProviderInterval, from: Date, to: Date): Promise<ProviderCandle[] | null>;
}
