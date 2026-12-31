import { Injectable, Logger } from '@nestjs/common';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { DataFreshness, OptionContractQuoteDto, OptionType } from '@atp/types';
import { getNseMarketSession } from '../market-data/nse-market-hours';

const execFileAsync = promisify(execFile);

const CURL_BIN = process.platform === 'win32' ? 'curl.exe' : 'curl';
const NSE_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
const INDEX_UNDERLYINGS = new Set(['NIFTY', 'BANKNIFTY', 'FINNIFTY', 'MIDCPNIFTY']);
const COOKIE_TTL_MS = 4 * 60 * 1000;
const CHAIN_CACHE_TTL_MS = 2_000;
const BACKOFF_MS = 30_000;
const TICK_CACHE_TTL_MS = 10_000;
const IST_OFFSET_MS = 5.5 * 3600 * 1000;

const LOT_SIZES: Record<string, number> = {
  NIFTY: 65,
  BANKNIFTY: 30,
  FINNIFTY: 60,
  MIDCPNIFTY: 120,
};
const MKT_LOTS_TTL_MS = 6 * 60 * 60 * 1000;

const MONTHS: Record<string, string> = {
  JAN: '01',
  FEB: '02',
  MAR: '03',
  APR: '04',
  MAY: '05',
  JUN: '06',
  JUL: '07',
  AUG: '08',
  SEP: '09',
  OCT: '10',
  NOV: '11',
  DEC: '12',
};
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export interface NseOptionSideData {
  strikePrice: number;
  expiryDate?: string;
  openInterest?: number;
  changeinOpenInterest?: number;
  pchangeinOpenInterest?: number;
  totalTradedVolume?: number;
  impliedVolatility?: number;
  lastPrice?: number;
  change?: number;
  pChange?: number;
  buyPrice1?: number;
  sellPrice1?: number;
  underlyingValue?: number;
  identifier?: string;
}

export interface NseLiveChainResult {
  underlying: string;
  spotPrice: number;
  expiryIso: string;
  expiryNse: string;
  expiriesIso: string[];
  rows: Array<{ strike: number; ce?: NseOptionSideData; pe?: NseOptionSideData }>;
  timestamp: string;
}

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

/** Converts NSE date `05-Jan-2027` or `05-01-2027` to ISO `2027-01-05`. */
export function nseDateToIso(d: string): string {
  const parts = d.trim().split('-');
  if (parts.length !== 3) return d;
  const [dd, mmOrName, yyyy] = parts;
  const mm = MONTHS[mmOrName.toUpperCase()] ?? mmOrName.padStart(2, '0');
  return `${yyyy}-${mm}-${dd.padStart(2, '0')}`;
}

/** Converts ISO `2027-01-05` to NSE `05-Jan-2027`. */
export function isoToNseDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  if (!m) return iso;
  const monthIdx = Number(m[2]) - 1;
  return `${m[3]}-${MONTH_NAMES[monthIdx] ?? m[2]}-${m[1]}`;
}

@Injectable()
export class NseOptionChainProvider {
  private readonly logger = new Logger(NseOptionChainProvider.name);
  private cookieHeader = '';
  private cookieAt = 0;
  private backoffUntil = 0;
  private readonly chainCache = new Map<string, { at: number; data: NseLiveChainResult }>();
  private readonly contractInfoCache = new Map<string, { at: number; expiriesNse: string[] }>();
  private readonly inflight = new Map<string, Promise<NseLiveChainResult | null>>();
  private readonly tickCache = new Map<string, { at: number; data: { ticks: Array<[number, number]>; previousClose: number | null } }>();
  private lotSizeMap = new Map<string, number>(Object.entries(LOT_SIZES));
  private lotSizesFetchedAt = 0;
  private lotSizesInflight: Promise<void> | null = null;

  private isAllowed(): boolean {
    return process.env.NODE_ENV !== 'production' || process.env.MARKET_DATA_ALLOW_UNLICENSED === 'true';
  }

  private async curlText(url: string, headers: Record<string, string>, includeHeaders = false): Promise<string> {
    const args = ['-s', '-L', '--max-time', '5'];
    if (includeHeaders) args.push('-i');
    for (const [k, v] of Object.entries(headers)) {
      args.push('-H', `${k}: ${v}`);
    }
    args.push(url);
    const { stdout } = await execFileAsync(CURL_BIN, args, { maxBuffer: 8 * 1024 * 1024 });
    return stdout;
  }

  private async ensureCookie(force = false): Promise<string> {
    if (!force && this.cookieHeader && Date.now() - this.cookieAt < COOKIE_TTL_MS) {
      return this.cookieHeader;
    }
    const raw = await this.curlText(
      'https://www.nseindia.com/option-chain',
      {
        'User-Agent': NSE_UA,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
      },
      true,
    );
    const cookies: string[] = [];
    for (const line of raw.split(/\r?\n/)) {
      const m = /^set-cookie:\s*([^;\r\n]+)/i.exec(line);
      if (m) cookies.push(m[1].trim());
    }
    if (cookies.length > 0) {
      this.cookieHeader = cookies.join('; ');
      this.cookieAt = Date.now();
    }
    return this.cookieHeader;
  }

  private async fetchNseJson<T>(url: string, retry = true): Promise<T | null> {
    if (Date.now() < this.backoffUntil) return null;
    try {
      const cookie = await this.ensureCookie();
      const body = await this.curlText(url, {
        'User-Agent': NSE_UA,
        Accept: 'application/json, text/plain, */*',
        'Accept-Language': 'en-US,en;q=0.9',
        Referer: 'https://www.nseindia.com/option-chain',
        ...(cookie ? { Cookie: cookie } : {}),
      });
      if (!body || body.trim().startsWith('<')) {
        if (retry) {
          await this.ensureCookie(true);
          return this.fetchNseJson<T>(url, false);
        }
        this.backoffUntil = Date.now() + BACKOFF_MS;
        return null;
      }
      return JSON.parse(body) as T;
    } catch (err) {
      this.logger.debug(`NSE option chain fetch failed (${url}): ${(err as Error).message}`);
      this.backoffUntil = Date.now() + BACKOFF_MS;
      return null;
    }
  }

  async getLotSize(underlying: string): Promise<number> {
    const clean = underlying.toUpperCase().trim();
    if (!this.isAllowed() || process.env.NODE_ENV === 'test') {
      return this.lotSizeMap.get(clean) ?? 1;
    }
    if (Date.now() - this.lotSizesFetchedAt > MKT_LOTS_TTL_MS) {
      if (!this.lotSizesInflight) {
        this.lotSizesInflight = (async () => {
          try {
            const csv = await this.curlText('https://nsearchives.nseindia.com/content/fo/fo_mktlots.csv', {
              'User-Agent': NSE_UA,
            });
            const next = new Map<string, number>(Object.entries(LOT_SIZES));
            for (const line of csv.split(/\r?\n/)) {
              const cols = line.split(',').map((c) => c.trim());
              if (cols.length < 3) continue;
              const sym = cols[1]?.toUpperCase();
              if (!sym || sym === 'SYMBOL') continue;
              const lot = cols.slice(2).map((v) => Number(v)).find((n) => Number.isFinite(n) && n > 0);
              if (lot) next.set(sym, Math.round(lot));
            }
            if (next.size > 10) {
              this.lotSizeMap = next;
              this.lotSizesFetchedAt = Date.now();
            }
          } catch (err) {
            this.logger.debug(`NSE fo_mktlots.csv fetch failed: ${(err as Error).message}`);
          } finally {
            this.lotSizesInflight = null;
          }
        })();
      }
      await this.lotSizesInflight;
    }
    return this.lotSizeMap.get(clean) ?? 1;
  }

  async getExpiries(underlying: string): Promise<string[]> {
    const clean = underlying.toUpperCase().trim();
    const cached = this.contractInfoCache.get(clean);
    if (cached && Date.now() - cached.at < 60_000) return cached.expiriesNse;

    const info = await this.fetchNseJson<{ expiryDates?: string[] }>(
      `https://www.nseindia.com/api/option-chain-contract-info?symbol=${encodeURIComponent(clean)}`,
    );
    const list = (info?.expiryDates ?? []).filter(Boolean);
    if (list.length > 0) {
      this.contractInfoCache.set(clean, { at: Date.now(), expiriesNse: list });
    }
    return list;
  }

  async fetchLiveChain(underlying: string, requestedExpiryIso?: string): Promise<NseLiveChainResult | null> {
    if (!this.isAllowed() || process.env.NODE_ENV === 'test') return null;

    const clean = underlying.toUpperCase().trim();
    const cacheKey = `${clean}:${requestedExpiryIso ?? 'NEXT'}`;
    const cached = this.chainCache.get(cacheKey);
    if (cached && Date.now() - cached.at < CHAIN_CACHE_TTL_MS) return cached.data;

    const existing = this.inflight.get(cacheKey);
    if (existing) return existing;

    const task = (async (): Promise<NseLiveChainResult | null> => {
      const expiriesNse = await this.getExpiries(clean);
      if (expiriesNse.length === 0) return null;

      const todayIso = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
      const upcomingNse = expiriesNse.filter((d) => nseDateToIso(d) >= todayIso);
      const activeList = upcomingNse.length > 0 ? upcomingNse : expiriesNse;

      let chosenNse = activeList[0];
      if (requestedExpiryIso) {
        const wantedNse = isoToNseDate(requestedExpiryIso);
        const exact = activeList.find((d) => d.toLowerCase() === wantedNse.toLowerCase() || nseDateToIso(d) === requestedExpiryIso);
        if (exact) chosenNse = exact;
      }

      const type = INDEX_UNDERLYINGS.has(clean) ? 'Indices' : 'Equities';
      const url = `https://www.nseindia.com/api/option-chain-v3?type=${type}&symbol=${encodeURIComponent(clean)}&expiry=${encodeURIComponent(chosenNse)}`;
      const json = await this.fetchNseJson<{
        records?: {
          underlyingValue?: number;
          timestamp?: string;
          data?: Array<{ strikePrice?: number; expiryDates?: string; CE?: NseOptionSideData; PE?: NseOptionSideData }>;
        };
      }>(url);

      const rawRows = json?.records?.data ?? [];
      if (rawRows.length === 0) return null;

      let spot = json?.records?.underlyingValue ?? 0;
      const rows: NseLiveChainResult['rows'] = [];
      for (const r of rawRows) {
        const strike = r.strikePrice ?? r.CE?.strikePrice ?? r.PE?.strikePrice;
        if (typeof strike !== 'number' || strike <= 0) continue;
        if (!spot) spot = r.CE?.underlyingValue ?? r.PE?.underlyingValue ?? 0;
        rows.push({ strike, ce: r.CE, pe: r.PE });
      }
      if (!spot || rows.length === 0) return null;

      rows.sort((a, b) => a.strike - b.strike);
      const result: NseLiveChainResult = {
        underlying: clean,
        spotPrice: round2(spot),
        expiryIso: nseDateToIso(chosenNse),
        expiryNse: chosenNse,
        expiriesIso: activeList.slice(0, 6).map(nseDateToIso),
        rows,
        timestamp: new Date().toISOString(),
      };
      this.chainCache.set(cacheKey, { at: Date.now(), data: result });
      return result;
    })();

    this.inflight.set(cacheKey, task);
    try {
      return await task;
    } finally {
      this.inflight.delete(cacheKey);
    }
  }

  /** Today's traded prices of one contract as [epoch ms, price], oldest first. */
  async fetchContractTicks(
    underlying: string,
    strike: number,
    optionType: OptionType,
    expiryIso: string,
  ): Promise<{ ticks: Array<[number, number]>; previousClose: number | null } | null> {
    const chain = await this.fetchLiveChain(underlying, expiryIso);
    // A different expiry or strike would be a different contract, so no nearest match here.
    if (!chain || chain.expiryIso !== expiryIso) return null;
    const row = chain.rows.find((r) => r.strike === strike);
    const id = (optionType === OptionType.CE ? row?.ce : row?.pe)?.identifier;
    if (!id) return null;

    const cached = this.tickCache.get(id);
    if (cached && Date.now() - cached.at < TICK_CACHE_TTL_MS) return cached.data;

    const json = await this.fetchNseJson<{ grapthData?: Array<[number, number]>; closePrice?: number }>(
      `https://www.nseindia.com/api/chart-databyindex?index=${encodeURIComponent(id)}`,
    );
    if (!json?.grapthData?.length) return null;
    const data = {
      // NSE writes the Indian wall clock into the timestamp as though it were UTC.
      ticks: json.grapthData.map(([t, p]): [number, number] => [t - IST_OFFSET_MS, p]),
      previousClose: json.closePrice && json.closePrice > 0 ? json.closePrice : null,
    };
    this.tickCache.set(id, { at: Date.now(), data });
    return data;
  }

  async getLiveOptionQuote(
    underlying: string,
    strike: number,
    optionType: OptionType,
    expiryIso?: string,
  ): Promise<OptionContractQuoteDto | null> {
    const chain = await this.fetchLiveChain(underlying, expiryIso);
    if (!chain) return null;

    // Exact strike match, or nearest available strike in NSE chain
    let row = chain.rows.find((r) => r.strike === strike);
    if (!row) {
      row = [...chain.rows].sort((a, b) => Math.abs(a.strike - strike) - Math.abs(b.strike - strike))[0];
    }
    const leg = optionType === OptionType.CE ? row?.ce : row?.pe;
    if (!row || !leg) return null;

    const ltp = leg.lastPrice && leg.lastPrice > 0 ? leg.lastPrice : leg.buyPrice1 || leg.sellPrice1 || 0;
    const lotSize = await this.getLotSize(chain.underlying);
    const isLive = getNseMarketSession().open;
    return {
      underlying: chain.underlying,
      symbol: `${chain.underlying} ${row.strike} ${optionType}`,
      strike: row.strike,
      optionType,
      expiry: chain.expiryIso,
      lotSize,
      ltp: round2(ltp),
      change: round2(leg.change ?? 0),
      changePercent: round2(leg.pChange ?? 0),
      bid: round2(leg.buyPrice1 ?? 0),
      ask: round2(leg.sellPrice1 ?? 0),
      oi: Math.round(leg.openInterest ?? 0),
      volume: Math.round(leg.totalTradedVolume ?? 0),
      iv: round2(leg.impliedVolatility ?? 0),
      underlyingSpot: chain.spotPrice,
      freshness: isLive ? DataFreshness.LIVE : DataFreshness.DELAYED,
      source: 'NSE_LIVE_OPTION_CHAIN',
      timestamp: chain.timestamp,
    };
  }
}
