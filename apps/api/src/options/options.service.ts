import { BadRequestException, Injectable } from '@nestjs/common';
import {
  DataFreshness,
  OptionChainAnalytics,
  OptionChainSnapshotDto,
  OptionContractDto,
  OptionContractsResponse,
  OptionGreeks,
  OptionStrikeRow,
  OptionType,
  PayoffLegInput,
  SetupDirection,
  StrategyPayoffResponse,
} from '@atp/types';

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

  async getLiveOrSimulatedChain(underlying = 'NIFTY', expiry?: string): Promise<OptionChainSnapshotDto> {
    const allowed = process.env.NODE_ENV !== 'production' || process.env.MARKET_DATA_ALLOW_UNLICENSED === 'true';
    if (!allowed) return this.getChain(underlying, expiry);

    const clean = underlying.toUpperCase().trim() || 'NIFTY';
    const isIndex = clean === 'NIFTY' || clean === 'BANKNIFTY' || clean === 'FINNIFTY' || clean === 'MIDCPNIFTY';
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const headers: Record<string, string> = {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
      Accept: 'application/json, text/plain, */*',
      'Accept-Language': 'en-US,en;q=0.9',
      Referer: 'https://www.nseindia.com/option-chain',
    };
    try {
      const homeRes = await fetch('https://www.nseindia.com', { headers, signal: controller.signal });
      const rawCookie = homeRes.headers.get('set-cookie');
      const cookie = rawCookie
        ?.split(',')
        .map((p) => p.split(';')[0]?.trim())
        .filter(Boolean)
        .join('; ');
      const endpoint = isIndex
        ? `https://www.nseindia.com/api/option-chain-indices?symbol=${encodeURIComponent(clean)}`
        : `https://www.nseindia.com/api/option-chain-equities?symbol=${encodeURIComponent(clean)}`;
      const res = await fetch(endpoint, { headers: cookie ? { ...headers, Cookie: cookie } : headers, signal: controller.signal });
      if (!res.ok) return this.getChain(clean, expiry);

      const json = (await res.json()) as {
        records?: {
          underlyingValue?: number;
          expiryDates?: string[];
          data?: Array<{
            strikePrice?: number;
            expiryDate?: string;
            CE?: { lastPrice?: number; bidprice?: number; askPrice?: number; openInterest?: number; changeinOpenInterest?: number; totalTradedVolume?: number; impliedVolatility?: number };
            PE?: { lastPrice?: number; bidprice?: number; askPrice?: number; openInterest?: number; changeinOpenInterest?: number; totalTradedVolume?: number; impliedVolatility?: number };
          }>;
        };
      };
      const spot = json.records?.underlyingValue;
      const expiries = json.records?.expiryDates ?? [];
      const rows = json.records?.data ?? [];
      if (typeof spot !== 'number' || rows.length === 0 || expiries.length === 0) {
        return this.getChain(clean, expiry);
      }
      const targetExpiry = expiry && expiries.includes(expiry) ? expiry : expiries[0];
      const filtered = rows
        .filter((r) => typeof r.strikePrice === 'number' && r.expiryDate === targetExpiry)
        .sort((a, b) => Math.abs((a.strikePrice ?? 0) - spot) - Math.abs((b.strikePrice ?? 0) - spot))
        .slice(0, 17)
        .sort((a, b) => (a.strikePrice ?? 0) - (b.strikePrice ?? 0));

      if (filtered.length === 0) return this.getChain(clean, expiry);

      const strikes: OptionStrikeRow[] = filtered.map((r) => {
        const strike = r.strikePrice!;
        const ceIv = Math.max(1, r.CE?.impliedVolatility ?? 14);
        const peIv = Math.max(1, r.PE?.impliedVolatility ?? 14);
        return {
          strike,
          ce: {
            ltp: round2(r.CE?.lastPrice ?? 0),
            bid: round2(r.CE?.bidprice ?? r.CE?.lastPrice ?? 0),
            ask: round2(r.CE?.askPrice ?? r.CE?.lastPrice ?? 0),
            oi: r.CE?.openInterest ?? 0,
            changeInOi: r.CE?.changeinOpenInterest ?? 0,
            volume: r.CE?.totalTradedVolume ?? 0,
            iv: round2(ceIv),
            greeks: this.calculateGreeks({ spot, strike, daysToExpiry: 7, ivPercent: ceIv, optionType: OptionType.CE }),
          },
          pe: {
            ltp: round2(r.PE?.lastPrice ?? 0),
            bid: round2(r.PE?.bidprice ?? r.PE?.lastPrice ?? 0),
            ask: round2(r.PE?.askPrice ?? r.PE?.lastPrice ?? 0),
            oi: r.PE?.openInterest ?? 0,
            changeInOi: r.PE?.changeinOpenInterest ?? 0,
            volume: r.PE?.totalTradedVolume ?? 0,
            iv: round2(peIv),
            greeks: this.calculateGreeks({ spot, strike, daysToExpiry: 7, ivPercent: peIv, optionType: OptionType.PE }),
          },
        };
      });

      const analytics = OptionsService.analyze(strikes, spot);
      return {
        underlying: clean,
        spotPrice: spot,
        expiry: targetExpiry,
        expiries: expiries.slice(0, 6),
        analytics,
        pcr: analytics.totalCeOi > 0 ? round2(analytics.totalPeOi / analytics.totalCeOi) : 0,
        maxPain: OptionsService.computeMaxPain(strikes),
        freshness: DataFreshness.DELAYED,
        label: 'DEVELOPMENT',
        source: 'NSE_OPTION_CHAIN',
        timestamp: new Date().toISOString(),
        strikes,
      };
    } catch {
      return this.getChain(clean, expiry);
    } finally {
      clearTimeout(timer);
    }
  }

  getChain(underlying = 'NIFTY', expiry: string = OptionsService.nextExpiry()): OptionChainSnapshotDto {
    const spot = underlying.toUpperCase() === 'BANKNIFTY' ? 52140 : 24485;
    const step = underlying.toUpperCase() === 'BANKNIFTY' ? 100 : 50;
    const atm = Math.round(spot / step) * step;
    const now = new Date().toISOString();

    const strikes: OptionStrikeRow[] = [];
    for (let offset = -8; offset <= 8; offset++) {
      const strike = atm + offset * step;
      const dist = Math.abs(spot - strike);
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
          iv: round2(13.5 + Math.abs(offset) * 0.4),
          greeks: this.calculateGreeks({ spot, strike, daysToExpiry: 8, ivPercent: 14, optionType: OptionType.CE }),
        },
        pe: {
          ltp: peLtp,
          bid: round2(peLtp - 0.5),
          ask: round2(peLtp + 0.5),
          oi: OptionsService.shapedOi(offset, -2, 2800000),
          changeInOi: Math.round(OptionsService.shapedOi(offset, -2, 2800000) * (0.2 + offset * 0.025)),
          volume: 420000,
          iv: round2(14.1 + Math.abs(offset) * 0.4),
          greeks: this.calculateGreeks({ spot, strike, daysToExpiry: 8, ivPercent: 14.2, optionType: OptionType.PE }),
        },
      });
    }

    const analytics = OptionsService.analyze(strikes, spot);
    return {
      underlying: underlying.toUpperCase(),
      spotPrice: spot,
      expiry,
      expiries: this.getContracts(underlying).expiries,
      analytics,
      pcr: analytics.totalCeOi > 0 ? round2(analytics.totalPeOi / analytics.totalCeOi) : 0,
      maxPain: OptionsService.computeMaxPain(strikes),
      freshness: DataFreshness.SIMULATED,
      label: 'SIMULATED',
      source: 'CURATED_MVP_FEED',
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
    FINNIFTY: 65,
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
