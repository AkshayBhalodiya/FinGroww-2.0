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

export interface MarketDataProvider {
  /** Returns null when no trustworthy quote is available. Never returns a made-up price. */
  getQuote(symbol: string): Promise<Quote | null>;
}
