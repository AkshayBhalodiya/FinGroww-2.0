import { IndexQuote, pickFutureMovers, pickMovers } from './movers';
import { ticksToCandles } from './tick-candles';
import { BadRequestException, Injectable, Optional } from '@nestjs/common';
import {
  DataFreshness,
  OptionChainAnalytics,
  OptionChainSnapshotDto,
  OptionContractDto,
  OptionContractQuoteDto,
  OptionContractsResponse,
  OptionGreeks,
  OptionStrikeRow,
  OptionType,
  PayoffLegInput,
  SetupDirection,
  PAPER_INDICES,
  StrategyPayoffResponse, OptionMoversDto, CandleInterval, OptionChartDto } from '@atp/types';
import { getNseMarketSession } from '../market-data/nse-market-hours';
import { NseLiveChainResult, NseOptionChainProvider, nseDateToIso } from './nse-option-chain.provider';
import { UpstoxService } from '../upstox/upstox.service';

function round4(n: number): number {
  return Math.round((n + Number.EPSILON) * 10000) / 10000;
}

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function normPdf(x: number): number {
  return Math.exp(-0.5 * x * x) / Math.sqrt(2 * Math.PI);
}

function normCdf(x: number): number {
  const a1 = 0.254829592;
  const a2 = -0.284496736;
  const a3 = 1.421413741;
  const a4 = -1.453152027;
  const a5 = 1.061405429;
  const p = 0.3275911;
  const sign = x < 0 ? -1 : 1;
  const absX = Math.abs(x) / Math.sqrt(2);
  const t = 1.0 / (1.0 + p * absX);
  const y = 1.0 - ((((a5 * t + a4) * t + a3) * t + a2) * t + a1) * t * Math.exp(-absX * absX);
  return 0.5 * (1.0 + sign * y);
}

@Injectable()
export class OptionsService {
  constructor(
    @Optional() private readonly nseOptionChain?: NseOptionChainProvider,
    @Optional() private readonly upstox?: UpstoxService,
  ) {}

  calculateGreeks(params: {
    spot: number;
    strike: number;
    daysToExpiry: number;
    ivPercent: number;
    optionType: OptionType;
    riskFreeRate?: number;
  }): OptionGreeks {
    const { spot, strike, daysToExpiry, ivPercent, optionType, riskFreeRate = 0.065 } = params;
    if (spot <= 0 || strike <= 0 || daysToExpiry <= 0 || ivPercent <= 0) {
      throw new BadRequestException({
        code: 'INVALID_GREEKS_INPUT',
        message: 'Spot, strike, daysToExpiry, and ivPercent must be positive',
      });
    }

    const T = daysToExpiry / 365;
    const sigma = ivPercent / 100;
    const sqrtT = Math.sqrt(T);
    const d1 = (Math.log(spot / strike) + (riskFreeRate + 0.5 * sigma * sigma) * T) / (sigma * sqrtT);
    const d2 = d1 - sigma * sqrtT;

    const delta = optionType === OptionType.CE ? normCdf(d1) : normCdf(d1) - 1;
    const gamma = normPdf(d1) / (spot * sigma * sqrtT);
    const thetaAnnual =
      optionType === OptionType.CE
        ? -(spot * normPdf(d1) * sigma) / (2 * sqrtT) - riskFreeRate * strike * Math.exp(-riskFreeRate * T) * normCdf(d2)
        : -(spot * normPdf(d1) * sigma) / (2 * sqrtT) + riskFreeRate * strike * Math.exp(-riskFreeRate * T) * normCdf(-d2);
    const vega = (spot * normPdf(d1) * sqrtT) / 100;

    return {
      delta: round4(delta),
      gamma: round4(gamma),
      theta: round2(thetaAnnual / 365),
      vega: round2(vega),
      source: 'BLACK_SCHOLES_MODEL',
      calculatedAt: new Date().toISOString(),
    };
  }

  async getLiveOrSimulatedChain(underlying = 'NIFTY', expiry?: string, strikeCount = 10): Promise<OptionChainSnapshotDto> {
    const clean = underlying.toUpperCase().trim() || 'NIFTY';
    const count = Math.min(20, Math.max(5, Math.floor(strikeCount) || 10));
    const broker = await this.upstox?.fetchLiveChain(clean, expiry).catch(() => null);
    if (broker) {
      return { ...(await this.buildChainFromNseLive(broker, count)), source: 'UPSTOX_LIVE_OPTION_CHAIN' };
    }
    const live = await this.nseOptionChain?.fetchLiveChain(clean, expiry).catch(() => null);
    if (live) {
      return this.buildChainFromNseLive(live, count);
    }

    const targetExpiry = expiry ?? OptionsService.nextExpiry();
    const { spot, vix } = await this.fetchYahooSpotAndVix(clean);
    if (spot) {
      return this.buildChainForSpot(clean, targetExpiry, spot, vix ?? 14, 'YAHOO_SPOT_VIX_BS');
    }
    return this.getChain(clean, targetExpiry);
  }

  /** Index option gainers and losers near the money, nearest expiry. */
  async getMovers(): Promise<OptionMoversDto> {
    const chains = await Promise.all(['NIFTY', 'BANKNIFTY'].map((u) => this.getLiveOrSimulatedChain(u)));
    return pickMovers(chains);
  }

  /** Index future gainers and losers, near month, from the indices' own day change. */
  async getFutureMovers(): Promise<OptionMoversDto> {
    const quotes = await Promise.all(
      PAPER_INDICES.map(async (underlying) => {
        const quote = await this.fetchYahooQuote(OptionsService.yahooSymbol(underlying));
        return quote && { underlying, ...quote };
      }),
    );
    return pickFutureMovers(quotes.filter((q): q is IndexQuote => q !== null), new Date());
  }

  /** Premium candles for a paper contract symbol; null when NSE has no trades to show for it. */
  async getContractChart(symbol: string, interval: CandleInterval): Promise<OptionChartDto | null> {
    const m = /^([A-Z0-9&-]+)-(\d{4})(\d{2})(\d{2})-(\d+(?:\.\d+)?)-(CE|PE)$/.exec(symbol.toUpperCase().trim());
    if (!m) return null;
    const [clean, underlying, year, month, day, strike, type] = m;
    const data = await this.nseOptionChain
      ?.fetchContractTicks(underlying, Number(strike), type as OptionType, `${year}-${month}-${day}`)
      .catch(() => null);
    if (!data) return null;
    return {
      symbol: clean,
      underlying,
      previousClose: data.previousClose,
      candles: ticksToCandles(data.ticks, clean, interval),
      source: 'NSE_SAMPLED_PRICES',
    };
  }

  async getLiveQuote(
    underlying: string,
    strike: number,
    optionType: OptionType,
    expiry?: string,
  ): Promise<OptionContractQuoteDto | null> {
    const clean = underlying.toUpperCase().trim();
    if (!clean || !Number.isFinite(strike) || strike <= 0) return null;
    return (await this.nseOptionChain?.getLiveOptionQuote(clean, strike, optionType, expiry).catch(() => null)) ?? null;
  }

  async getLiveQuotesBatch(
    items: Array<{ symbol: string; strike: number; optionType: OptionType; expiry?: string }>,
  ): Promise<Record<string, OptionContractQuoteDto>> {
    const out: Record<string, OptionContractQuoteDto> = {};
    if (!this.nseOptionChain || items.length === 0) return out;
    const limited = items.slice(0, 15);
    await Promise.all(
      limited.map(async (item) => {
        const sym = item.symbol.toUpperCase().trim();
        if (!sym || !Number.isFinite(item.strike) || item.strike <= 0) return;
        const quote = await this.nseOptionChain!.getLiveOptionQuote(sym, item.strike, item.optionType, item.expiry).catch(() => null);
        if (quote) {
          out[`${sym}:${item.strike}:${item.optionType}`] = quote;
        }
      }),
    );
    return out;
  }

  async getLiveContracts(underlying = 'NIFTY', expiry?: string): Promise<OptionContractsResponse> {
    const fallback = this.getContracts(underlying, expiry);
    const clean = underlying.toUpperCase().trim() || 'NIFTY';
    const expiriesNse = await this.nseOptionChain?.getExpiries(clean).catch(() => []);
    if (!expiriesNse || expiriesNse.length === 0) return fallback;

    const todayIso = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
    const upcoming = expiriesNse.map(nseDateToIso).filter((iso) => iso >= todayIso).slice(0, 6);
    if (upcoming.length === 0) return fallback;

    return {
      ...fallback,
      expiries: upcoming,
      source: 'NSE_LIVE_OPTION_CHAIN',
      timestamp: new Date().toISOString(),
    };
  }

  private async buildChainFromNseLive(live: NseLiveChainResult, strikeCount = 10): Promise<OptionChainSnapshotDto> {
    const spot = live.spotPrice;
    const dte = Math.max(1, Math.round((new Date(live.expiryIso).getTime() - Date.now()) / 86400000));
    const lotSize = (await this.nseOptionChain?.getLotSize(live.underlying).catch(() => 1)) ?? 1;
    // Focus on +-strikeCount strikes around ATM for display, while keeping full strikes sorted
    let atmIdx = 0;
    let bestDiff = Infinity;
    for (let i = 0; i < live.rows.length; i++) {
      const diff = Math.abs(live.rows[i].strike - spot);
      if (diff < bestDiff) {
        bestDiff = diff;
        atmIdx = i;
      }
    }
    const start = Math.max(0, atmIdx - strikeCount);
    const end = Math.min(live.rows.length, atmIdx + strikeCount + 1);
    const windowRows = live.rows.slice(start, end);

    const strikes: OptionStrikeRow[] = windowRows.map((r) => {
      const ceIv = r.ce?.impliedVolatility && r.ce.impliedVolatility > 0 ? r.ce.impliedVolatility : 14;
      const peIv = r.pe?.impliedVolatility && r.pe.impliedVolatility > 0 ? r.pe.impliedVolatility : 14.5;
      const ceLtp = round2(r.ce?.lastPrice ?? r.ce?.buyPrice1 ?? 0);
      const peLtp = round2(r.pe?.lastPrice ?? r.pe?.buyPrice1 ?? 0);

      return {
        strike: r.strike,
        ce: r.ce
          ? {
              ltp: ceLtp,
              bid: round2(r.ce.buyPrice1 ?? ceLtp),
              ask: round2(r.ce.sellPrice1 ?? ceLtp),
              changePercent: round2(r.ce.pChange ?? 0),
              oi: Math.round(r.ce.openInterest ?? 0),
              changeInOi: Math.round(r.ce.changeinOpenInterest ?? 0),
              iv: round2(r.ce.impliedVolatility ?? 0),
              volume: Math.round(r.ce.totalTradedVolume ?? 0),
              greeks: this.calculateGreeks({ spot, strike: r.strike, daysToExpiry: dte, ivPercent: ceIv, optionType: OptionType.CE }),
            }
          : undefined,
        pe: r.pe
          ? {
              ltp: peLtp,
              bid: round2(r.pe.buyPrice1 ?? peLtp),
              ask: round2(r.pe.sellPrice1 ?? peLtp),
              changePercent: round2(r.pe.pChange ?? 0),
              oi: Math.round(r.pe.openInterest ?? 0),
              changeInOi: Math.round(r.pe.changeinOpenInterest ?? 0),
              iv: round2(r.pe.impliedVolatility ?? 0),
              volume: Math.round(r.pe.totalTradedVolume ?? 0),
              greeks: this.calculateGreeks({ spot, strike: r.strike, daysToExpiry: dte, ivPercent: peIv, optionType: OptionType.PE }),
            }
          : undefined,
      };
    });

    const totalCeOi = strikes.reduce((a, r) => a + (r.ce?.oi ?? 0), 0);
    const totalPeOi = strikes.reduce((a, r) => a + (r.pe?.oi ?? 0), 0);
    const isLive = getNseMarketSession().open;

    return {
      label: 'NSE_LIVE',
      underlying: live.underlying,
      spotPrice: spot,
      lotSize,
      expiry: live.expiryIso,
      expiries: live.expiriesIso,
      pcr: round2(totalPeOi / Math.max(1, totalCeOi)),
      maxPain: OptionsService.computeMaxPain(strikes),
      analytics: OptionsService.analyze(strikes, spot),
      freshness: isLive ? DataFreshness.LIVE : DataFreshness.DELAYED,
      source: 'NSE_LIVE_OPTION_CHAIN',
      timestamp: live.timestamp,
      strikes,
    };
  }

  private static yahooSymbol(underlying: string): string {
    return (
      underlying === 'NIFTY' ? '^NSEI' :
      underlying === 'BANKNIFTY' ? '^NSEBANK' :
      underlying === 'FINNIFTY' ? 'NIFTY_FIN_SERVICE.NS' :
      underlying === 'MIDCPNIFTY' ? 'NIFTY_MID_SELECT.NS' :
      `${underlying}.NS`
    );
  }

  private async fetchYahooQuote(symbol: string): Promise<{ price: number; previousClose: number } | null> {
    const allowed = process.env.NODE_ENV !== 'production' || process.env.MARKET_DATA_ALLOW_UNLICENSED === 'true';
    if (!allowed) return null;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3000);
    try {
      const res = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1m&range=1d`, {
        headers: { 'User-Agent': 'Mozilla/5.0' },
        signal: controller.signal,
      });
      if (!res.ok) return null;
      const json = (await res.json()) as {
        chart?: { result?: Array<{ meta?: { regularMarketPrice?: number; chartPreviousClose?: number; previousClose?: number } }> };
      };
      const meta = json.chart?.result?.[0]?.meta;
      const p = meta?.regularMarketPrice;
      if (typeof p !== 'number' || !Number.isFinite(p) || p <= 0) return null;
      return { price: round2(p), previousClose: round2(meta?.chartPreviousClose ?? meta?.previousClose ?? 0) };
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  private async fetchYahooSpotAndVix(underlying: string): Promise<{ spot: number | null; vix: number | null }> {
    const [spot, vix] = await Promise.all([
      this.fetchYahooQuote(OptionsService.yahooSymbol(underlying)),
      this.fetchYahooQuote('^INDIAVIX'),
    ]);
    return { spot: spot?.price ?? null, vix: vix?.price ?? null };
  }

  getChain(underlying = 'NIFTY', expiry: string = OptionsService.nextExpiry()): OptionChainSnapshotDto {
    const clean = underlying.toUpperCase();
    const spot = clean === 'BANKNIFTY' ? 52140 : 24485;
    return this.buildChainForSpot(clean, expiry, spot, 14, 'CURATED_MVP_FEED');
  }

  private buildChainForSpot(
    underlying: string,
    expiry: string,
    spot: number,
    baseIv: number,
    source: string,
  ): OptionChainSnapshotDto {
    const step = underlying === 'BANKNIFTY' ? 100 : underlying === 'MIDCPNIFTY' ? 25 : 50;
    const atm = Math.round(spot / step) * step;
    const now = new Date().toISOString();

    const strikes: OptionStrikeRow[] = [];
    for (let offset = -8; offset <= 8; offset++) {
      const strike = atm + offset * step;
      const dist = Math.abs(spot - strike);
      const ceIv = round2(Math.max(5, baseIv + Math.abs(offset) * 0.4));
      const peIv = round2(Math.max(5, baseIv + 0.5 + Math.abs(offset) * 0.4));
      const ceLtp = round2(Math.max(12, (spot > strike ? spot - strike : 0) + 125 - dist * 0.18));
      const peLtp = round2(Math.max(12, (strike > spot ? strike - spot : 0) + 120 - dist * 0.18));

      strikes.push({
        strike,
        ce: {
          ltp: ceLtp,
          bid: round2(ceLtp - 0.5),
          ask: round2(ceLtp + 0.5),
          oi: OptionsService.shapedOi(offset, 2, 2600000),
          changeInOi: Math.round(OptionsService.shapedOi(offset, 2, 2600000) * (0.35 - offset * 0.03)),
          volume: 450000,
          iv: ceIv,
          greeks: this.calculateGreeks({ spot, strike, daysToExpiry: 8, ivPercent: ceIv, optionType: OptionType.CE }),
        },
        pe: {
          ltp: peLtp,
          bid: round2(peLtp - 0.5),
          ask: round2(peLtp + 0.5),
          oi: OptionsService.shapedOi(offset, -2, 2800000),
          changeInOi: Math.round(OptionsService.shapedOi(offset, -2, 2800000) * (0.2 + offset * 0.025)),
          volume: 420000,
          iv: peIv,
          greeks: this.calculateGreeks({ spot, strike, daysToExpiry: 8, ivPercent: peIv, optionType: OptionType.PE }),
        },
      });
    }

    const analytics = OptionsService.analyze(strikes, spot);
    return {
      underlying,
      spotPrice: spot,
      expiry,
      expiries: this.getContracts(underlying).expiries,
      analytics,
      pcr: analytics.totalCeOi > 0 ? round2(analytics.totalPeOi / analytics.totalCeOi) : 0,
      maxPain: OptionsService.computeMaxPain(strikes),
      freshness: DataFreshness.SIMULATED,
      label: 'SIMULATED',
      source,
      timestamp: now,
      strikes,
    };
  }

  /** Deterministic bell-shaped OI profile peaking `peak` strikes away from ATM (sample data). */
  static shapedOi(offset: number, peak: number, amplitude: number): number {
    return Math.round(900000 + amplitude * Math.exp(-((offset - peak) ** 2) / 6));
  }

  /** Strike at which total option-writer payout (CE+PE OI x intrinsic) at expiry is minimal. */
  static computeMaxPain(strikes: OptionStrikeRow[]): number {
    let best = strikes[0]?.strike ?? 0;
    let bestPain = Number.POSITIVE_INFINITY;
    for (const candidate of strikes) {
      let pain = 0;
      for (const row of strikes) {
        pain += (row.ce?.oi ?? 0) * Math.max(0, candidate.strike - row.strike);
        pain += (row.pe?.oi ?? 0) * Math.max(0, row.strike - candidate.strike);
      }
      if (pain < bestPain) {
        bestPain = pain;
        best = candidate.strike;
      }
    }
    return best;
  }

  /** Support = heaviest put-OI strikes at/below spot; resistance = heaviest call-OI strikes at/above spot. */
  static analyze(strikes: OptionStrikeRow[], spot: number): OptionChainAnalytics {
    const top = (rows: OptionStrikeRow[], pick: (r: OptionStrikeRow) => number): number[] =>
      [...rows].sort((a, b) => pick(b) - pick(a)).slice(0, 2).map((r) => r.strike);
    const below = strikes.filter((r) => r.strike <= spot);
    const above = strikes.filter((r) => r.strike >= spot);
    const pct = (chg: number, oi: number): number => (oi - chg > 0 ? round2((chg / (oi - chg)) * 100) : 0);
    const mostActiveOi = [...strikes]
      .map((r) => ({
        strike: r.strike,
        ceOi: r.ce?.oi ?? 0,
        peOi: r.pe?.oi ?? 0,
        totalOi: (r.ce?.oi ?? 0) + (r.pe?.oi ?? 0),
        ceChangeOiPercent: pct(r.ce?.changeInOi ?? 0, r.ce?.oi ?? 0),
        peChangeOiPercent: pct(r.pe?.changeInOi ?? 0, r.pe?.oi ?? 0),
      }))
      .sort((a, b) => b.totalOi - a.totalOi)
      .slice(0, 4);
    return {
      support: top(below.length ? below : strikes, (r) => r.pe?.oi ?? 0),
      resistance: top(above.length ? above : strikes, (r) => r.ce?.oi ?? 0),
      mostActiveOi,
      totalCeOi: strikes.reduce((a, r) => a + (r.ce?.oi ?? 0), 0),
      totalPeOi: strikes.reduce((a, r) => a + (r.pe?.oi ?? 0), 0),
    };
  }

  private static readonly LOT_SIZES: Record<string, number> = {
    NIFTY: 75,
    BANKNIFTY: 30,
    FINNIFTY: 60,
    MIDCPNIFTY: 120,
  };

  static nextExpiry(): string {
    const d = new Date();
    d.setUTCHours(0, 0, 0, 0);
    while (d.getUTCDay() !== 4) d.setUTCDate(d.getUTCDate() + 1);
    return d.toISOString().slice(0, 10);
  }

  /** Upcoming Thursday weekly expiries plus month-end, as a contract-master stand-in until a licensed feed is wired. */
  getContracts(underlying = 'NIFTY', expiry?: string): OptionContractsResponse {
    const u = underlying.toUpperCase().trim();
    if (!/^[A-Z0-9&-]{1,20}$/.test(u)) {
      throw new BadRequestException({ code: 'INVALID_UNDERLYING', message: 'Invalid underlying symbol' });
    }
    const step = u === 'BANKNIFTY' ? 100 : 50;
    const spot = u === 'BANKNIFTY' ? 52140 : 24485;
    const atm = Math.round(spot / step) * step;
    const lotSize = OptionsService.LOT_SIZES[u] ?? 1;

    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);
    const expiries: string[] = [];
    const cursor = new Date(today);
    while (expiries.length < 4) {
      if (cursor.getUTCDay() === 4 && cursor >= today) expiries.push(cursor.toISOString().slice(0, 10));
      cursor.setUTCDate(cursor.getUTCDate() + 1);
    }

    if (expiry && !/^\d{4}-\d{2}-\d{2}$/.test(expiry)) {
      throw new BadRequestException({ code: 'INVALID_EXPIRY', message: 'Expiry must be YYYY-MM-DD' });
    }
    const selected = expiry ? [expiry] : expiries;

    const contracts: OptionContractDto[] = [];
    for (const exp of selected) {
      const dte = Math.max(0, Math.round((new Date(exp).getTime() - today.getTime()) / 86400000));
      for (let offset = -5; offset <= 5; offset++) {
        for (const optionType of [OptionType.CE, OptionType.PE]) {
          const strike = atm + offset * step;
          contracts.push({
            underlying: u,
            symbol: `${u} ${strike} ${optionType}`,
            expiry: exp,
            strike,
            optionType,
            lotSize,
            daysToExpiry: dte,
            isWeekly: expiries.includes(exp),
          });
        }
      }
    }

    return {
      underlying: u,
      expiries,
      contracts,
      source: 'CURATED_MVP_FEED',
      timestamp: new Date().toISOString(),
    };
  }

  calculatePayoff(legs: PayoffLegInput[], spotCenter: number): StrategyPayoffResponse {
    if (!legs || legs.length === 0) {
      throw new BadRequestException({ code: 'EMPTY_LEGS', message: 'At least one option leg is required' });
    }

    const minSpot = Math.max(1, Math.round(spotCenter * 0.9));
    const maxSpot = Math.round(spotCenter * 1.1);
    const step = Math.max(10, Math.round((maxSpot - minSpot) / 40));

    const pnlAtSpot = (spot: number): number => {
      let total = 0;
      for (const leg of legs) {
        const qty = leg.lots * leg.lotSize;
        const intrinsic =
          leg.optionType === OptionType.CE
            ? Math.max(0, spot - leg.strike)
            : Math.max(0, leg.strike - spot);
        const perUnitPnl =
          leg.side === SetupDirection.BUY ? intrinsic - leg.premium : leg.premium - intrinsic;
        total += perUnitPnl * qty;
      }
      return round2(total);
    };

    const points: Array<{ spot: number; pnl: number }> = [];
    for (let s = minSpot; s <= maxSpot; s += step) {
      points.push({ spot: s, pnl: pnlAtSpot(s) });
    }

    const breakevens: number[] = [];
    for (let i = 1; i < points.length; i++) {
      const prev = points[i - 1];
      const curr = points[i];
      if ((prev.pnl <= 0 && curr.pnl >= 0) || (prev.pnl >= 0 && curr.pnl <= 0)) {
        if (curr.pnl !== prev.pnl) {
          const ratio = Math.abs(prev.pnl) / Math.abs(curr.pnl - prev.pnl);
          breakevens.push(round2(prev.spot + ratio * (curr.spot - prev.spot)));
        }
      }
    }

    const pnls = points.map((p) => p.pnl);
    const netPremium = round2(
      legs.reduce((acc, l) => {
        const qty = l.lots * l.lotSize;
        return acc + (l.side === SetupDirection.BUY ? -l.premium * qty : l.premium * qty);
      }, 0),
    );

    const units = (side: SetupDirection, type: OptionType): number =>
      legs
        .filter((l) => l.side === side && l.optionType === type)
        .reduce((acc, l) => acc + l.lots * l.lotSize, 0);
    const warnings: string[] = [];
    const uncoveredShortCalls = units(SetupDirection.SELL, OptionType.CE) > units(SetupDirection.BUY, OptionType.CE);
    const uncoveredShortPuts = units(SetupDirection.SELL, OptionType.PE) > units(SetupDirection.BUY, OptionType.PE);
    if (uncoveredShortCalls) {
      warnings.push('Uncovered short calls carry theoretically unlimited loss if the underlying rises sharply.');
    }
    if (uncoveredShortPuts) {
      warnings.push('Uncovered short puts carry very large loss if the underlying falls towards zero.');
    }
    warnings.push('Payoff is computed at expiry on the displayed spot range only; premiums are indicative, not executable.');

    return {
      points,
      breakevens,
      maxProfit: Math.max(...pnls),
      maxLoss: uncoveredShortCalls ? 'UNLIMITED' : Math.min(...pnls),
      netPremium,
      warnings,
    };
  }
}
