import { Injectable } from '@nestjs/common';
import { CapBand } from '@atp/types';

const LIST = 'https://nsearchives.nseindia.com/content/indices';
const DAY_MS = 86_400_000;

/** Symbols of a published index list; null when the text is not such a list. */
export function parseSymbols(csv: string): Set<string> | null {
  const [header, ...rows] = csv.trim().split(/\r?\n/);
  const columns = header.split(',').map((c) => c.trim());
  // Counted from the end, because a company name before it may hold commas.
  const fromEnd = columns.length - columns.indexOf('Symbol');
  if (!columns.includes('Symbol') || rows.length === 0) return null;
  return new Set(rows.map((row) => row.split(',').at(-fromEnd)?.trim() ?? '').filter(Boolean));
}

/**
 * Company size by the published index lists: NIFTY 100 is large, NIFTY Midcap 150 mid, the rest small.
 * Unofficial use of NSE's files (development/local); off in production unless MARKET_DATA_ALLOW_UNLICENSED=true.
 */
@Injectable()
export class CapBandsService {
  private cached?: { at: number; bandOf: (symbol: string) => CapBand };

  async load(): Promise<((symbol: string) => CapBand) | null> {
    if (process.env.NODE_ENV === 'production' && process.env.MARKET_DATA_ALLOW_UNLICENSED !== 'true') return null;
    if (this.cached && Date.now() - this.cached.at < DAY_MS) return this.cached.bandOf;
    const [large, mid] = await Promise.all([this.list('ind_nifty100list'), this.list('ind_niftymidcap150list')]);
    if (!large || !mid) return null;
    const bandOf = (symbol: string): CapBand => (large.has(symbol) ? 'LARGE' : mid.has(symbol) ? 'MID' : 'SMALL');
    this.cached = { at: Date.now(), bandOf };
    return bandOf;
  }

  private async list(name: string): Promise<Set<string> | null> {
    try {
      const res = await fetch(`${LIST}/${name}.csv`, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(5000) });
      return res.ok ? parseSymbols(await res.text()) : null;
    } catch {
      return null;
    }
  }
}
