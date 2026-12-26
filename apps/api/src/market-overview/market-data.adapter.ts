import { Injectable, Logger } from '@nestjs/common';
import { DataFreshness, MarketIndexItem, MarketOverviewData } from '@atp/types';

interface YahooChartMeta {
  symbol: string;
  regularMarketPrice?: number;
  chartPreviousClose?: number;
  previousClose?: number;
  marketState?: string;
}

const INDEX_SYMBOLS = [
  { apiSymbol: '^NSEI', symbol: 'NIFTY', name: 'NIFTY 50' },
  { apiSymbol: '^NSEBANK', symbol: 'BANKNIFTY', name: 'NIFTY BANK' },
  { apiSymbol: '^BSESN', symbol: 'SENSEX', name: 'BSE SENSEX' },
  { apiSymbol: '^INDIAVIX', symbol: 'INDIAVIX', name: 'INDIA VIX' },
];

const STOCK_SYMBOLS = [
  { apiSymbol: 'RELIANCE.NS', symbol: 'RELIANCE' },
  { apiSymbol: 'TCS.NS', symbol: 'TCS' },
  { apiSymbol: 'HDFCBANK.NS', symbol: 'HDFCBANK' },
  { apiSymbol: 'ICICIBANK.NS', symbol: 'ICICIBANK' },
  { apiSymbol: 'SBIN.NS', symbol: 'SBIN' },
  { apiSymbol: 'INFY.NS', symbol: 'INFY' },
];

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

@Injectable()
export class LiveMarketDataAdapter {
  private readonly logger = new Logger(LiveMarketDataAdapter.name);
  private lastOverview: MarketOverviewData | null = null;
  private inflight: Promise<MarketOverviewData> | null = null;

  private async fetchQuote(apiSymbol: string): Promise<YahooChartMeta | null> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    try {
      const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(apiSymbol)}?interval=1m&range=1d`;
      const res = await fetch(url, {
        headers: { 'User-Agent': 'Mozilla/5.0' },
        signal: controller.signal,
      });
      if (!res.ok) return null;
      const json = (await res.json()) as {
        chart?: { result?: Array<{ meta?: YahooChartMeta }> };
      };
      return json.chart?.result?.[0]?.meta ?? null;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * The Yahoo endpoint is an unlicensed development source. In production it is
   * disabled unless MARKET_DATA_ALLOW_UNLICENSED=true, so no unlicensed data is
   * redistributed before a licensed provider adapter replaces it.
   */
  private isSourceAllowed(): boolean {
    return process.env.NODE_ENV !== 'production' || process.env.MARKET_DATA_ALLOW_UNLICENSED === 'true';
  }

  private markStale(overview: MarketOverviewData): MarketOverviewData {
    return {
      ...overview,
      freshness: DataFreshness.STALE,
      indices: overview.indices.map((index) => ({ ...index, freshness: DataFreshness.STALE })),
    };
  }

  /** Latest price and previous close for NSE symbols; symbols with no quote are omitted. */
  async getQuotes(symbols: string[]): Promise<Record<string, { price: number; previousClose: number }>> {
    const out: Record<string, { price: number; previousClose: number }> = {};
    if (!this.isSourceAllowed()) return out;
    const unique = [...new Set(symbols.map((s) => s.toUpperCase().trim()))].filter((s) => /^[A-Z0-9&-]{1,20}$/.test(s));
    await Promise.all(
      unique.map(async (sym) => {
        const meta = await this.fetchQuote(`${sym}.NS`);
        const price = meta?.regularMarketPrice;
        if (price && price > 0) {
          out[sym] = { price: round2(price), previousClose: round2(meta?.chartPreviousClose ?? meta?.previousClose ?? price) };
        }
      }),
    );
    return out;
  }

  async fetchLiveOverview(): Promise<MarketOverviewData> {
    if (!this.isSourceAllowed()) {
      return {
        indices: [],
        breadth: { advances: 0, declines: 0, unchanged: 0 },
        gainers: [],
        losers: [],
        freshness: DataFreshness.STALE,
        source: 'NO_LICENSED_PROVIDER_CONFIGURED',
        timestamp: new Date().toISOString(),
      };
    }
    if (this.inflight) return this.inflight;

    this.inflight = (async () => {
      try {
        const [indexResults, stockResults] = await Promise.all([
          Promise.all(INDEX_SYMBOLS.map((s) => this.fetchQuote(s.apiSymbol))),
          Promise.all(STOCK_SYMBOLS.map((s) => this.fetchQuote(s.apiSymbol))),
        ]);

        const now = new Date().toISOString();
        let anyRegular = false;

        const indices: MarketIndexItem[] = INDEX_SYMBOLS.map((cfg, idx) => {
          const meta = indexResults[idx];
          const prev = meta?.chartPreviousClose ?? meta?.previousClose ?? 0;
          const price = meta?.regularMarketPrice ?? prev;
          const change = prev > 0 ? round2(price - prev) : 0;
          const changePercent = prev > 0 ? round2((change / prev) * 100) : 0;
          const isRegular = meta?.marketState === 'REGULAR';
          if (isRegular) anyRegular = true;

          return {
            symbol: cfg.symbol,
            name: cfg.name,
            lastPrice: round2(price),
            change,
            changePercent,
            freshness: isRegular ? DataFreshness.LIVE : DataFreshness.DELAYED,
            source: 'YAHOO_NSE_FEED',
            timestamp: now,
          };
        }).filter((i) => i.lastPrice > 0);

        const stocks = STOCK_SYMBOLS.map((cfg, idx) => {
          const meta = stockResults[idx];
          const prev = meta?.chartPreviousClose ?? meta?.previousClose ?? 0;
          const price = meta?.regularMarketPrice ?? prev;
          const changePercent = prev > 0 ? round2(((price - prev) / prev) * 100) : 0;
          if (meta?.marketState === 'REGULAR') anyRegular = true;
          return {
            symbol: cfg.symbol,
            lastPrice: round2(price),
            changePercent,
          };
        }).filter((s) => s.lastPrice > 0);

        if (indices.length === 0 && this.lastOverview) {
          return this.markStale(this.lastOverview);
        }

        const sorted = [...stocks].sort((a, b) => b.changePercent - a.changePercent);
        const gainers = sorted.slice(0, 3);
        const losers = [...sorted].reverse().slice(0, 3);
        const advances = stocks.filter((s) => s.changePercent > 0).length;
        const declines = stocks.filter((s) => s.changePercent < 0).length;

        const overview: MarketOverviewData = {
          indices,
          breadth: {
            advances,
            declines,
            unchanged: Math.max(0, stocks.length - advances - declines),
          },
          gainers,
          losers,
          freshness: anyRegular ? DataFreshness.LIVE : DataFreshness.DELAYED,
          source: 'YAHOO_NSE_FEED',
          timestamp: now,
        };

        this.lastOverview = overview;
        return overview;
      } catch (err) {
        this.logger.warn(`Live market fetch failed: ${(err as Error).message}`);
        if (this.lastOverview) return this.markStale(this.lastOverview);
        return {
          indices: [],
          breadth: { advances: 0, declines: 0, unchanged: 0 },
          gainers: [],
          losers: [],
          freshness: DataFreshness.STALE,
          source: 'YAHOO_NSE_FEED_UNAVAILABLE',
          timestamp: new Date().toISOString(),
        };
      } finally {
        this.inflight = null;
      }
    })();

    return this.inflight;
  }
}
