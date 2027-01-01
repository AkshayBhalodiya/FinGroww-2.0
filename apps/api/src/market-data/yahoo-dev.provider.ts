import { Injectable } from '@nestjs/common';
import { MarketDataProvider, ProviderCandle, ProviderInterval, Quote, SourceLabel } from './market-data.provider';

interface YahooQuoteArrays {
  open?: Array<number | null>;
  high?: Array<number | null>;
  low?: Array<number | null>;
  close?: Array<number | null>;
  volume?: Array<number | null>;
}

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
  readonly source = 'YAHOO_DEV';
  readonly label: SourceLabel = 'DEVELOPMENT';

  private isSourceAllowed(): boolean {
    return process.env.NODE_ENV !== 'production' || process.env.MARKET_DATA_ALLOW_UNLICENSED === 'true';
  }

  private toYahooSymbol(symbol: string): string {
    const clean = symbol.toUpperCase().trim();
    if (clean === 'NIFTY') return '^NSEI';
    if (clean === 'BANKNIFTY') return '^NSEBANK';
    if (clean === 'FINNIFTY') return 'NIFTY_FIN_SERVICE.NS';
    if (clean === 'MIDCPNIFTY') return 'NIFTY_MID_SELECT.NS';
    if (clean === 'SENSEX') return '^BSESN';
    if (clean === 'INDIAVIX') return '^INDIAVIX';
    return `${clean}.NS`;
  }

  async getCandles(symbol: string, interval: ProviderInterval, from: Date, to: Date): Promise<ProviderCandle[] | null> {
    if (!this.isSourceAllowed()) return null;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      const apiSymbol = this.toYahooSymbol(symbol);
      const period1 = Math.floor(from.getTime() / 1000);
      const period2 = Math.floor(to.getTime() / 1000);
      const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(apiSymbol)}?interval=${encodeURIComponent(interval)}&period1=${period1}&period2=${period2}`;
      const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: controller.signal });
      if (!res.ok) return null;

      const json = (await res.json()) as {
        chart?: { result?: Array<{ timestamp?: number[]; indicators?: { quote?: YahooQuoteArrays[] } }> };
      };
      const result = json.chart?.result?.[0];
      const q = result?.indicators?.quote?.[0];
      if (!result?.timestamp || !q) return null;

      const bars: ProviderCandle[] = [];
      result.timestamp.forEach((ts, i) => {
        const open = q.open?.[i];
        const high = q.high?.[i];
        const low = q.low?.[i];
        const close = q.close?.[i];
        const volume = q.volume?.[i];
        // Skip incomplete bars (Yahoo returns nulls for non-trading slots).
        if ([open, high, low, close].some((v) => typeof v !== 'number')) return;
        bars.push({ time: new Date(ts * 1000), open: open!, high: high!, low: low!, close: close!, volume: typeof volume === 'number' ? volume : 0 });
      });
      return bars;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  async getQuote(symbol: string): Promise<Quote | null> {
    if (!this.isSourceAllowed()) return null;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      const apiSymbol = this.toYahooSymbol(symbol);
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
