import { Injectable } from '@nestjs/common';
import { MarketDataProvider, ProviderCandle, Quote, SourceLabel } from './market-data.provider';

const FETCH_TIMEOUT_MS = 3500;
const COOKIE_TTL_MS = 5 * 60 * 1000;
/** After a timeout or refusal, leave NSE alone for a while so every quote does not pay the full timeout. */
const BACKOFF_MS = 5 * 60 * 1000;
/** The equity endpoint has no quote for these. */
const INDEX_SYMBOLS = new Set(['NIFTY', 'BANKNIFTY', 'SENSEX', 'FINNIFTY', 'MIDCPNIFTY', 'INDIAVIX']);

const NSE_HEADERS: Record<string, string> = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  Accept: 'application/json, text/plain, */*',
  'Accept-Language': 'en-US,en;q=0.9',
  Referer: 'https://www.nseindia.com/',
};

/**
 * Unofficial NSE India web/charting endpoint provider (development/local use).
 * Disabled in production unless MARKET_DATA_ALLOW_UNLICENSED=true.
 */
@Injectable()
export class NseChartingProvider implements MarketDataProvider {
  readonly source = 'NSE_CHARTING';
  readonly label: SourceLabel = 'DEVELOPMENT';

  private cachedCookie: string | null = null;
  private cookieFetchedAt = 0;
  private skipUntil = 0;

  private isSourceAllowed(): boolean {
    return process.env.NODE_ENV !== 'production' || process.env.MARKET_DATA_ALLOW_UNLICENSED === 'true';
  }

  private async getSessionCookie(signal: AbortSignal): Promise<string | null> {
    if (this.cachedCookie && Date.now() - this.cookieFetchedAt < COOKIE_TTL_MS) {
      return this.cachedCookie;
    }
    const res = await fetch('https://www.nseindia.com', { headers: NSE_HEADERS, signal });
    if (!res.ok) return null;
    const raw = res.headers.get('set-cookie');
    if (!raw) return null;
    const cookie = raw
      .split(',')
      .map((part) => part.split(';')[0]?.trim())
      .filter(Boolean)
      .join('; ');
    if (!cookie) return null;
    this.cachedCookie = cookie;
    this.cookieFetchedAt = Date.now();
    return cookie;
  }

  async getQuote(symbol: string): Promise<Quote | null> {
    if (!this.isSourceAllowed()) return null;

    const clean = symbol.toUpperCase().trim();
    if (INDEX_SYMBOLS.has(clean) || Date.now() < this.skipUntil) return null;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      const cookie = await this.getSessionCookie(controller.signal);
      const headers = cookie ? { ...NSE_HEADERS, Cookie: cookie } : NSE_HEADERS;
      const url = `https://www.nseindia.com/api/quote-equity?symbol=${encodeURIComponent(clean)}`;
      const res = await fetch(url, { headers, signal: controller.signal });
      if (!res.ok) {
        // A refusal applies to every symbol; other statuses (unknown symbol) do not.
        if (res.status === 401 || res.status === 403 || res.status === 429) this.skipUntil = Date.now() + BACKOFF_MS;
        this.cachedCookie = null;
        return null;
      }
      const json = (await res.json()) as {
        priceInfo?: { lastPrice?: number; close?: number };
        metadata?: { lastUpdateTime?: string };
      };
      const price = json.priceInfo?.lastPrice ?? json.priceInfo?.close;
      if (typeof price !== 'number' || !Number.isFinite(price) || price <= 0) return null;

      const parsedAsOf = json.metadata?.lastUpdateTime ? new Date(json.metadata.lastUpdateTime) : new Date();
      const asOf = Number.isNaN(parsedAsOf.getTime()) ? new Date() : parsedAsOf;
      return {
        symbol: clean,
        price,
        asOf,
        source: this.source,
        label: this.label,
      };
    } catch {
      this.skipUntil = Date.now() + BACKOFF_MS;
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  /** NSE charting endpoint returns intraday tick series rather than OHLCV daily bars; daily bars come from YahooDevProvider. */
  async getCandles(_symbol: string, _interval: '1d', _from: Date, _to: Date): Promise<ProviderCandle[] | null> {
    return null;
  }
}
