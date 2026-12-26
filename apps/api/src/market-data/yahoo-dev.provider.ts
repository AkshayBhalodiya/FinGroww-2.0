import { Injectable } from '@nestjs/common';
import { MarketDataProvider, Quote } from './market-data.provider';

interface YahooChartMeta {
  symbol?: string;
  regularMarketPrice?: number;
  regularMarketTime?: number;
}

const FETCH_TIMEOUT_MS = 3500;

/**
 * Unofficial, unlicensed Yahoo Finance endpoint. Development only.
 * Disabled in production unless MARKET_DATA_ALLOW_UNLICENSED=true (same rule as market-overview).
 */
@Injectable()
export class YahooDevProvider implements MarketDataProvider {
  private isSourceAllowed(): boolean {
    return process.env.NODE_ENV !== 'production' || process.env.MARKET_DATA_ALLOW_UNLICENSED === 'true';
  }

  async getQuote(symbol: string): Promise<Quote | null> {
    if (!this.isSourceAllowed()) return null;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      const apiSymbol = `${symbol.toUpperCase().trim()}.NS`;
      const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(apiSymbol)}?interval=1m&range=1d`;
      const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: controller.signal });
      if (!res.ok) return null;

      const json = (await res.json()) as { chart?: { result?: Array<{ meta?: YahooChartMeta }> } };
      const meta = json.chart?.result?.[0]?.meta;
      if (!meta || typeof meta.regularMarketPrice !== 'number' || typeof meta.regularMarketTime !== 'number') {
        return null;
      }
      if (!(meta.regularMarketPrice > 0)) return null;

      return {
        symbol: symbol.toUpperCase().trim(),
        price: meta.regularMarketPrice,
        asOf: new Date(meta.regularMarketTime * 1000),
        source: 'YAHOO_DEV',
        label: 'DEVELOPMENT',
      };
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }
}
