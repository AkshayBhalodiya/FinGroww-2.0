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
  { apiSymbol: 'NIFTY_FIN_SERVICE.NS', symbol: 'FINNIFTY', name: 'NIFTY FIN SERVICE' },
  { apiSymbol: '^NSEMDCP50', symbol: 'MIDCP50', name: 'NIFTY MIDCAP 50' },
];

type IndexTag = 'NIFTY50' | 'BANKNIFTY' | 'SENSEX';

const STOCK_SYMBOLS: Array<{ apiSymbol: string; symbol: string; indices: IndexTag[] }> = [
  { apiSymbol: 'ADANIENT.NS', symbol: 'ADANIENT', indices: ['NIFTY50'] },
  { apiSymbol: 'ADANIPORTS.NS', symbol: 'ADANIPORTS', indices: ['NIFTY50', 'SENSEX'] },
  { apiSymbol: 'APOLLOHOSP.NS', symbol: 'APOLLOHOSP', indices: ['NIFTY50'] },
  { apiSymbol: 'ASIANPAINT.NS', symbol: 'ASIANPAINT', indices: ['NIFTY50', 'SENSEX'] },
  { apiSymbol: 'AUBANK.NS', symbol: 'AUBANK', indices: ['BANKNIFTY'] },
  { apiSymbol: 'AXISBANK.NS', symbol: 'AXISBANK', indices: ['NIFTY50', 'BANKNIFTY', 'SENSEX'] },
  { apiSymbol: 'BAJAJ-AUTO.NS', symbol: 'BAJAJ-AUTO', indices: ['NIFTY50'] },
  { apiSymbol: 'BAJAJFINSV.NS', symbol: 'BAJAJFINSV', indices: ['NIFTY50', 'SENSEX'] },
  { apiSymbol: 'BAJFINANCE.NS', symbol: 'BAJFINANCE', indices: ['NIFTY50', 'SENSEX'] },
  { apiSymbol: 'BANDHANBNK.NS', symbol: 'BANDHANBNK', indices: ['BANKNIFTY'] },
  { apiSymbol: 'BANKBARODA.NS', symbol: 'BANKBARODA', indices: ['BANKNIFTY'] },
  { apiSymbol: 'BEL.NS', symbol: 'BEL', indices: ['NIFTY50'] },
  { apiSymbol: 'BHARTIARTL.NS', symbol: 'BHARTIARTL', indices: ['NIFTY50', 'SENSEX'] },
  { apiSymbol: 'BPCL.NS', symbol: 'BPCL', indices: ['NIFTY50'] },
  { apiSymbol: 'BRITANNIA.NS', symbol: 'BRITANNIA', indices: ['NIFTY50'] },
  { apiSymbol: 'CANBK.NS', symbol: 'CANBK', indices: ['BANKNIFTY'] },
  { apiSymbol: 'CIPLA.NS', symbol: 'CIPLA', indices: ['NIFTY50'] },
  { apiSymbol: 'COALINDIA.NS', symbol: 'COALINDIA', indices: ['NIFTY50'] },
  { apiSymbol: 'DRREDDY.NS', symbol: 'DRREDDY', indices: ['NIFTY50'] },
  { apiSymbol: 'EICHERMOT.NS', symbol: 'EICHERMOT', indices: ['NIFTY50'] },
  { apiSymbol: 'FEDERALBNK.NS', symbol: 'FEDERALBNK', indices: ['BANKNIFTY'] },
  { apiSymbol: 'GRASIM.NS', symbol: 'GRASIM', indices: ['NIFTY50'] },
  { apiSymbol: 'HCLTECH.NS', symbol: 'HCLTECH', indices: ['NIFTY50', 'SENSEX'] },
  { apiSymbol: 'HDFCBANK.NS', symbol: 'HDFCBANK', indices: ['NIFTY50', 'BANKNIFTY', 'SENSEX'] },
  { apiSymbol: 'HDFCLIFE.NS', symbol: 'HDFCLIFE', indices: ['NIFTY50'] },
  { apiSymbol: 'HEROMOTOCO.NS', symbol: 'HEROMOTOCO', indices: ['NIFTY50'] },
  { apiSymbol: 'HINDALCO.NS', symbol: 'HINDALCO', indices: ['NIFTY50'] },
  { apiSymbol: 'HINDUNILVR.NS', symbol: 'HINDUNILVR', indices: ['NIFTY50', 'SENSEX'] },
  { apiSymbol: 'ICICIBANK.NS', symbol: 'ICICIBANK', indices: ['NIFTY50', 'BANKNIFTY', 'SENSEX'] },
  { apiSymbol: 'IDFCFIRSTB.NS', symbol: 'IDFCFIRSTB', indices: ['BANKNIFTY'] },
  { apiSymbol: 'INDUSINDBK.NS', symbol: 'INDUSINDBK', indices: ['NIFTY50', 'BANKNIFTY', 'SENSEX'] },
  { apiSymbol: 'INFY.NS', symbol: 'INFY', indices: ['NIFTY50', 'SENSEX'] },
  { apiSymbol: 'ITC.NS', symbol: 'ITC', indices: ['NIFTY50', 'SENSEX'] },
  { apiSymbol: 'JSWSTEEL.NS', symbol: 'JSWSTEEL', indices: ['NIFTY50', 'SENSEX'] },
  { apiSymbol: 'KOTAKBANK.NS', symbol: 'KOTAKBANK', indices: ['NIFTY50', 'BANKNIFTY', 'SENSEX'] },
  { apiSymbol: 'LT.NS', symbol: 'LT', indices: ['NIFTY50', 'SENSEX'] },
  { apiSymbol: 'M&M.NS', symbol: 'M&M', indices: ['NIFTY50', 'SENSEX'] },
  { apiSymbol: 'MARUTI.NS', symbol: 'MARUTI', indices: ['NIFTY50', 'SENSEX'] },
  { apiSymbol: 'NESTLEIND.NS', symbol: 'NESTLEIND', indices: ['NIFTY50', 'SENSEX'] },
  { apiSymbol: 'NTPC.NS', symbol: 'NTPC', indices: ['NIFTY50', 'SENSEX'] },
  { apiSymbol: 'ONGC.NS', symbol: 'ONGC', indices: ['NIFTY50'] },
  { apiSymbol: 'PNB.NS', symbol: 'PNB', indices: ['BANKNIFTY'] },
  { apiSymbol: 'POWERGRID.NS', symbol: 'POWERGRID', indices: ['NIFTY50', 'SENSEX'] },
  { apiSymbol: 'RELIANCE.NS', symbol: 'RELIANCE', indices: ['NIFTY50', 'SENSEX'] },
  { apiSymbol: 'SBILIFE.NS', symbol: 'SBILIFE', indices: ['NIFTY50'] },
  { apiSymbol: 'SBIN.NS', symbol: 'SBIN', indices: ['NIFTY50', 'BANKNIFTY', 'SENSEX'] },
  { apiSymbol: 'SHRIRAMFIN.NS', symbol: 'SHRIRAMFIN', indices: ['NIFTY50'] },
  { apiSymbol: 'SUNPHARMA.NS', symbol: 'SUNPHARMA', indices: ['NIFTY50', 'SENSEX'] },
  { apiSymbol: 'TATACONSUM.NS', symbol: 'TATACONSUM', indices: ['NIFTY50'] },
  { apiSymbol: 'TATAMOTORS.NS', symbol: 'TATAMOTORS', indices: ['NIFTY50', 'SENSEX'] },
  { apiSymbol: 'TATASTEEL.NS', symbol: 'TATASTEEL', indices: ['NIFTY50', 'SENSEX'] },
  { apiSymbol: 'TCS.NS', symbol: 'TCS', indices: ['NIFTY50', 'SENSEX'] },
  { apiSymbol: 'TECHM.NS', symbol: 'TECHM', indices: ['NIFTY50', 'SENSEX'] },
  { apiSymbol: 'TITAN.NS', symbol: 'TITAN', indices: ['NIFTY50', 'SENSEX'] },
  { apiSymbol: 'TRENT.NS', symbol: 'TRENT', indices: ['NIFTY50'] },
  { apiSymbol: 'ULTRACEMCO.NS', symbol: 'ULTRACEMCO', indices: ['NIFTY50', 'SENSEX'] },
  { apiSymbol: 'WIPRO.NS', symbol: 'WIPRO', indices: ['NIFTY50'] },
  { apiSymbol: 'ZOMATO.NS', symbol: 'ZOMATO', indices: ['SENSEX'] },
];

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

@Injectable()
export class LiveMarketDataAdapter {
  private readonly logger = new Logger(LiveMarketDataAdapter.name);
  private lastOverview: MarketOverviewData | null = null;
  private lastFetchedAt = 0;
  private inflight: Promise<MarketOverviewData> | null = null;

  private async fetchQuote(apiSymbol: string): Promise<YahooChartMeta | null> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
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

  private async fetchBatched<T>(items: T[], batchSize: number, fn: (item: T) => Promise<YahooChartMeta | null>): Promise<Array<YahooChartMeta | null>> {
    const results: Array<YahooChartMeta | null> = [];
    for (let i = 0; i < items.length; i += batchSize) {
      const slice = items.slice(i, i + batchSize);
      const batchRes = await Promise.all(slice.map(fn));
      results.push(...batchRes);
    }
    return results;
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
    const cacheTtlMs = process.env.NODE_ENV === 'test' ? 0 : 15000;
    if (cacheTtlMs > 0 && this.lastOverview && Date.now() - this.lastFetchedAt < cacheTtlMs) {
      return this.lastOverview;
    }
    if (this.inflight) return this.inflight;

    this.inflight = (async () => {
      try {
        const [indexResults, stockResults] = await Promise.race([
          Promise.all([
            Promise.all(INDEX_SYMBOLS.map((s) => this.fetchQuote(s.apiSymbol))),
            this.fetchBatched(STOCK_SYMBOLS, 15, (s) => this.fetchQuote(s.apiSymbol)),
          ]),
          new Promise<never>((_, reject) => setTimeout(() => reject(new Error('Overview fetch timeout')), 6000)),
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
            indices: cfg.indices,
          };
        }).filter((s) => s.lastPrice > 0);

        if (indices.length === 0 && this.lastOverview) {
          return this.markStale(this.lastOverview);
        }

        const sorted = [...stocks].sort((a, b) => b.changePercent - a.changePercent);
        const gainers = sorted.slice(0, 5);
        const losers = [...sorted].reverse().slice(0, 5);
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
          stocks,
          freshness: anyRegular ? DataFreshness.LIVE : DataFreshness.DELAYED,
          source: 'YAHOO_NSE_FEED',
          timestamp: now,
        };

        this.lastOverview = overview;
        this.lastFetchedAt = Date.now();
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
