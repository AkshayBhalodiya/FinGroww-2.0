import { Injectable } from '@nestjs/common';
import { MarketDataProvider, ProviderCandle, ProviderInterval, Quote, SourceLabel } from './market-data.provider';
import { NseChartingProvider } from './nse-charting.provider';
import { YahooDevProvider } from './yahoo-dev.provider';

/**
 * Tries NSE first for quotes, then falls back to Yahoo Finance.
 * Uses Yahoo Finance for 1d OHLCV bars. Never fabricates data.
 */
@Injectable()
export class CompositeMarketDataProvider implements MarketDataProvider {
  readonly source = 'NSE_AND_YAHOO';
  readonly label: SourceLabel = 'DEVELOPMENT';

  constructor(
    private readonly nse: NseChartingProvider,
    private readonly yahoo: YahooDevProvider,
  ) {}

  async getQuote(symbol: string): Promise<Quote | null> {
    const nseQuote = await this.nse.getQuote(symbol);
    if (nseQuote) return nseQuote;
    return this.yahoo.getQuote(symbol);
  }

  async getCandles(symbol: string, interval: ProviderInterval, from: Date, to: Date): Promise<ProviderCandle[] | null> {
    return this.yahoo.getCandles(symbol, interval, from, to);
  }
}
