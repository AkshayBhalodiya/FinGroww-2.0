import { Injectable, Logger } from '@nestjs/common';
import { DataFreshness, MarketIndexItem, MarketOverviewData } from '@atp/types';
import { FNO_UNIVERSE, IndexTag, sectorForSymbol } from './fno-universe';
import { classifyQuoteAge } from '../market-data/quote-freshness';

interface YahooChartMeta {
  symbol: string;
  regularMarketPrice?: number;
  regularMarketVolume?: number;
  chartPreviousClose?: number;
  previousClose?: number;
  regularMarketTime?: number;
}

const INDEX_SYMBOLS = [
  { apiSymbol: '^NSEI', symbol: 'NIFTY', name: 'NIFTY 50' },
  { apiSymbol: '^NSEBANK', symbol: 'BANKNIFTY', name: 'NIFTY BANK' },
  { apiSymbol: '^BSESN', symbol: 'SENSEX', name: 'BSE SENSEX' },
  { apiSymbol: '^INDIAVIX', symbol: 'INDIAVIX', name: 'INDIA VIX' },
  { apiSymbol: 'NIFTY_FIN_SERVICE.NS', symbol: 'FINNIFTY', name: 'NIFTY FIN SERVICE' },
  { apiSymbol: '^NSEMDCP50', symbol: 'MIDCP50', name: 'NIFTY MIDCAP 50' },
];

const CORE_STOCKS = FNO_UNIVERSE.filter(
  (s) => s.indices.includes('NIFTY50') || s.indices.includes('BANKNIFTY') || s.indices.includes('SENSEX'),
);
const EXTENDED_FNO_STOCKS = FNO_UNIVERSE.filter(
  (s) => !s.indices.includes('NIFTY50') && !s.indices.includes('BANKNIFTY') && !s.indices.includes('SENSEX'),
);

/** A last trade older than this means the market is closed or the feed is lagging. */
const LIVE_MAX_AGE_SECONDS = 120;

/** Yahoo's chart endpoint sends no market state, so the last trade time is the only evidence of a live price. */
function isLiveQuote(meta: YahooChartMeta | null | undefined): boolean {
  if (!meta?.regularMarketTime) return false;
  return classifyQuoteAge(new Date(meta.regularMarketTime * 1000), new Date(), LIVE_MAX_AGE_SECONDS) === DataFreshness.LIVE;
}

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

@Injectable()
export class LiveMarketDataAdapter {
  private readonly logger = new Logger(LiveMarketDataAdapter.name);
  private lastOverview: MarketOverviewData | null = null;
  private lastFetchedAt = 0;
  private inflight: Promise<MarketOverviewData> | null = null;
  private readonly extendedCache = new Map<string, { symbol: string; lastPrice: number; changePercent: number; volume: number; sector: string; indices: IndexTag[] }>();
  private extendedRefreshing = false;
  private extendedLastAt = 0;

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

    if (process.env.NODE_ENV !== 'test' && !this.extendedRefreshing && Date.now() - this.extendedLastAt > 30000) {
      this.refreshExtendedFno().catch(() => undefined);
    }

    this.inflight = (async () => {
      try {
        const [indexResults, stockResults] = await Promise.race([
          Promise.all([
            Promise.all(INDEX_SYMBOLS.map((s) => this.fetchQuote(s.apiSymbol))),
            this.fetchBatched(CORE_STOCKS, 15, (s) => this.fetchQuote(`${s.symbol}.NS`)),
          ]),
          new Promise<never>((_, reject) => setTimeout(() => reject(new Error('Overview fetch timeout')), 6000)),
        ]);

        const now = new Date().toISOString();
        let anyLive = false;

        const indices: MarketIndexItem[] = INDEX_SYMBOLS.map((cfg, idx) => {
          const meta = indexResults[idx];
          const prev = meta?.chartPreviousClose ?? meta?.previousClose ?? 0;
          const price = meta?.regularMarketPrice ?? prev;
          const change = prev > 0 ? round2(price - prev) : 0;
          const changePercent = prev > 0 ? round2((change / prev) * 100) : 0;
          const isLive = isLiveQuote(meta);
          if (isLive) anyLive = true;

          return {
            symbol: cfg.symbol,
            name: cfg.name,
            lastPrice: round2(price),
            change,
            changePercent,
            freshness: isLive ? DataFreshness.LIVE : DataFreshness.DELAYED,
            source: 'YAHOO_NSE_FEED',
            timestamp: now,
          };
        }).filter((i) => i.lastPrice > 0);

        const coreStocks = CORE_STOCKS.map((cfg, idx) => {
          const meta = stockResults[idx];
          const prev = meta?.chartPreviousClose ?? meta?.previousClose ?? 0;
          const price = meta?.regularMarketPrice ?? prev;
          const changePercent = prev > 0 ? round2(((price - prev) / prev) * 100) : 0;
          if (isLiveQuote(meta)) anyLive = true;
          return {
            symbol: cfg.symbol,
            lastPrice: round2(price),
            changePercent,
            volume: meta?.regularMarketVolume ?? 0,
            sector: sectorForSymbol(cfg.symbol),
            indices: cfg.indices,
          };
        }).filter((s) => s.lastPrice > 0);

        const stocks = [...coreStocks, ...this.extendedCache.values()].sort((a, b) => a.symbol.localeCompare(b.symbol));

        if (indices.length === 0 && this.lastOverview) {
          return this.markStale(this.lastOverview);
        }

        const sorted = [...stocks].sort((a, b) => b.changePercent - a.changePercent);
        const gainers = sorted.slice(0, 5);
        const losers = [...sorted].reverse().slice(0, 5);
        const topVolume = [...stocks]
          .filter((s) => s.volume > 0)
          .sort((a, b) => b.volume - a.volume)
          .slice(0, 5)
          .map((s) => ({ symbol: s.symbol, lastPrice: s.lastPrice, changePercent: s.changePercent, volume: s.volume }));

        const sectorBuckets = new Map<string, number[]>();
        for (const s of stocks) {
          if (s.sector === 'Other') continue;
          const list = sectorBuckets.get(s.sector) ?? [];
          list.push(s.changePercent);
          sectorBuckets.set(s.sector, list);
        }
        const topSectors = [...sectorBuckets.entries()]
          .map(([sector, changes]) => ({
            sector,
            avgChangePercent: round2(changes.reduce((a, b) => a + b, 0) / changes.length),
            stockCount: changes.length,
          }))
          .sort((a, b) => b.avgChangePercent - a.avgChangePercent)
          .slice(0, 6);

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
          topVolume,
          topSectors,
          stocks,
          freshness: anyLive ? DataFreshness.LIVE : DataFreshness.DELAYED,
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

  private async refreshExtendedFno(): Promise<void> {
    this.extendedRefreshing = true;
    try {
      const results = await this.fetchBatched(EXTENDED_FNO_STOCKS, 20, (s) => this.fetchQuote(`${s.symbol}.NS`));
      EXTENDED_FNO_STOCKS.forEach((cfg, idx) => {
        const meta = results[idx];
        const prev = meta?.chartPreviousClose ?? meta?.previousClose ?? 0;
        const price = meta?.regularMarketPrice ?? prev;
        if (price > 0) {
          const changePercent = prev > 0 ? round2(((price - prev) / prev) * 100) : 0;
          this.extendedCache.set(cfg.symbol, {
            symbol: cfg.symbol,
            lastPrice: round2(price),
            changePercent,
            volume: meta?.regularMarketVolume ?? 0,
            sector: sectorForSymbol(cfg.symbol),
            indices: cfg.indices,
          });
        }
      });
      this.extendedLastAt = Date.now();
    } finally {
      this.extendedRefreshing = false;
    }
  }
}
