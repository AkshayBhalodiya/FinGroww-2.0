import {
  DataFreshness,
  OptionChainSnapshotDto,
  OptionGreeks,
  OptionLegQuote,
  OptionType,
  SetupDirection,
} from '@atp/types';

export interface OptionsAnalysisConfig {
  minVolume: number;
  minOi: number;
  maxSpreadPercent: number;
  maxQuoteAgeMs: number;
  optionStopLossPercent: number;
  targetDeltaMin: number;
  targetDeltaMax: number;
}

export const DEFAULT_OPTIONS_ANALYSIS_CONFIG: OptionsAnalysisConfig = {
  minVolume: 100,
  minOi: 500,
  maxSpreadPercent: 3.5,
  maxQuoteAgeMs: 15 * 60_000,
  optionStopLossPercent: 25,
  targetDeltaMin: 0.45,
  targetDeltaMax: 0.65,
};

export interface IndexOptionAnalysisResult {
  accepted: boolean;
  rejectionReason: string | null;
  underlyingAnalysis: {
    symbol: string;
    spotPrice: number;
    direction: SetupDirection;
    note: string;
  };
  optionContractAnalysis: {
    contractSymbol: string;
    expiry: string;
    daysToExpiry: number;
    strike: number;
    optionType: OptionType;
    lotSize: number;
    ltp: number;
    bid: number | null;
    ask: number | null;
    spreadPercent: number | null;
    volume: number;
    oi: number;
    iv: number | null;
    greeks: OptionGreeks | null;
    optionStopLoss: number;
    optionTargets: [number, number, number];
    thetaDecayRisk: 'LOW' | 'MODERATE' | 'HIGH';
    source: string;
    freshness: DataFreshness;
    quoteTimestamp: string;
  } | null;
}

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

const INDEX_LOT_SIZES: Record<string, number> = {
  NIFTY: 25,
  BANKNIFTY: 15,
  FINNIFTY: 25,
  MIDCPNIFTY: 50,
};

export function analyzeIndexOptionContract(
  chain: OptionChainSnapshotDto | null | undefined,
  params: {
    underlying: string;
    direction: SetupDirection;
    nowMs?: number;
    lotSizeOverride?: number;
    config?: Partial<OptionsAnalysisConfig>;
  },
): IndexOptionAnalysisResult {
  const cfg: OptionsAnalysisConfig = { ...DEFAULT_OPTIONS_ANALYSIS_CONFIG, ...params.config };
  const sym = params.underlying.toUpperCase().trim();
  const nowMs = params.nowMs ?? Date.now();
  const spotPrice = chain?.spotPrice ?? 0;

  const underlyingAnalysis = {
    symbol: sym,
    spotPrice,
    direction: params.direction,
    note: `Underlying index (${sym} spot ₹${spotPrice}) directional bias: ${params.direction}`,
  };

  if (!chain || !Array.isArray(chain.strikes) || chain.strikes.length === 0 || spotPrice <= 0) {
    return {
      accepted: false,
      rejectionReason: `MISSING_CONTRACT: No option chain strikes available for ${sym}`,
      underlyingAnalysis,
      optionContractAnalysis: null,
    };
  }

  // 1) Stale option-chain check
  if (chain.freshness === DataFreshness.STALE) {
    return {
      accepted: false,
      rejectionReason: `STALE_OPTION_CHAIN: Option chain freshness is STALE for ${sym}`,
      underlyingAnalysis,
      optionContractAnalysis: null,
    };
  }
  const quoteTs = new Date(chain.timestamp).getTime();
  if (!Number.isFinite(quoteTs) || nowMs - quoteTs > cfg.maxQuoteAgeMs) {
    return {
      accepted: false,
      rejectionReason: `STALE_OPTION_CHAIN: Option chain quote timestamp (${chain.timestamp}) exceeds max age`,
      underlyingAnalysis,
      optionContractAnalysis: null,
    };
  }

  // 2) Expiry validation
  const expiryMs = new Date(`${chain.expiry}T15:30:00+05:30`).getTime();
  if (!Number.isFinite(expiryMs) || expiryMs <= nowMs) {
    return {
      accepted: false,
      rejectionReason: `INVALID_EXPIRY: Expiry ${chain.expiry} is invalid or already expired`,
      underlyingAnalysis,
      optionContractAnalysis: null,
    };
  }
  const daysToExpiry = Math.max(1, Math.ceil((expiryMs - nowMs) / 86_400_000));

  // 3) Lot size validation
  const lotSize = params.lotSizeOverride ?? INDEX_LOT_SIZES[sym] ?? 0;
  if (lotSize <= 0) {
    return {
      accepted: false,
      rejectionReason: `INVALID_LOT_SIZE: Missing authoritative lot size for ${sym}`,
      underlyingAnalysis,
      optionContractAnalysis: null,
    };
  }

  // 4) Resolve actual available contract from chain maximizing expected % ROI across OTM / ATM / near-ITM (delta 0.32..0.62)
  const optionType = params.direction === SetupDirection.BUY ? OptionType.CE : OptionType.PE;
  const candidates = chain.strikes
    .map((row) => {
      const leg: OptionLegQuote | undefined = optionType === OptionType.CE ? row.ce : row.pe;
      return leg ? { strike: row.strike, leg } : null;
    })
    .filter((x): x is { strike: number; leg: OptionLegQuote } => x !== null && x.leg.ltp > 0);

  if (candidates.length === 0) {
    return {
      accepted: false,
      rejectionReason: `MISSING_CONTRACT: No ${optionType} contracts with valid LTP found on ${sym} chain`,
      underlyingAnalysis,
      optionContractAnalysis: null,
    };
  }

  const expectedSpotMove = spotPrice * (daysToExpiry <= 2 ? 0.008 : 0.015);
  const sweetSpot = candidates.filter((c) => {
    if (!c.leg.greeks) return true;
    const d = Math.abs(c.leg.greeks.delta);
    return d >= 0.32 && d <= 0.62;
  });
  const pool = sweetSpot.length > 0 ? sweetSpot : candidates;

  const scoreCandidate = (c: { strike: number; leg: OptionLegQuote }): number => {
    const prem = c.leg.ask && c.leg.ask > 0 ? c.leg.ask : c.leg.ltp;
    const delta = c.leg.greeks ? Math.abs(c.leg.greeks.delta) : Math.max(0.25, 0.5 - Math.abs(c.strike - spotPrice) / (spotPrice * 0.04));
    const gamma = c.leg.greeks ? Math.abs(c.leg.greeks.gamma) : 0;
    const theta = c.leg.greeks ? Math.abs(c.leg.greeks.theta) : 0;
    const expectedGain = delta * expectedSpotMove + 0.5 * gamma * expectedSpotMove * expectedSpotMove;
    const dailyThetaDrag = daysToExpiry <= 2 ? theta * 1.5 : theta;
    const netExpectedRoi = (expectedGain - dailyThetaDrag) / Math.max(1, prem);
    const spreadPct = c.leg.bid && c.leg.ask && c.leg.ask > c.leg.bid ? (c.leg.ask - c.leg.bid) / prem : 0;
    const liquidBonus = c.leg.volume >= cfg.minVolume && c.leg.oi >= cfg.minOi ? 0.2 : -0.5;
    return netExpectedRoi - spreadPct * 2 + liquidBonus;
  };

  const best = pool.reduce((acc, cur) => (scoreCandidate(cur) > scoreCandidate(acc) ? cur : acc));

  const { strike, leg } = best;

  // 5) Liquidity & bid-ask spread checks
  if (leg.volume < cfg.minVolume || leg.oi < cfg.minOi) {
    return {
      accepted: false,
      rejectionReason: `ILLIQUID_CONTRACT: ${sym} ${strike} ${optionType} volume=${leg.volume} (min ${cfg.minVolume}), OI=${leg.oi} (min ${cfg.minOi})`,
      underlyingAnalysis,
      optionContractAnalysis: null,
    };
  }

  const bid = typeof leg.bid === 'number' && leg.bid > 0 ? leg.bid : null;
  const ask = typeof leg.ask === 'number' && leg.ask > 0 ? leg.ask : null;
  let spreadPercent: number | null = null;
  if (bid !== null && ask !== null && ask >= bid) {
    const mid = (bid + ask) / 2;
    spreadPercent = mid > 0 ? round2(((ask - bid) / mid) * 100) : null;
    if (spreadPercent !== null && spreadPercent > cfg.maxSpreadPercent) {
      return {
        accepted: false,
        rejectionReason: `WIDE_SPREAD: ${sym} ${strike} ${optionType} bid-ask spread ${spreadPercent}% exceeds max ${cfg.maxSpreadPercent}%`,
        underlyingAnalysis,
        optionContractAnalysis: null,
      };
    }
  }

  // 6) Option-specific SL, targets, and theta decay risk
  const entryPremium = ask ?? leg.ltp;
  const optionStopLoss = round2(Math.max(0.5, entryPremium * (1 - cfg.optionStopLossPercent / 100)));
  const riskPrem = Math.max(0.5, entryPremium - optionStopLoss);
  const optionTargets: [number, number, number] = [
    round2(entryPremium + 1.0 * riskPrem),
    round2(entryPremium + 1.8 * riskPrem),
    round2(entryPremium + 2.6 * riskPrem),
  ];

  const theta = leg.greeks?.theta ?? null;
  const dailyThetaPct = theta !== null && entryPremium > 0 ? Math.abs(theta) / entryPremium : 0;
  const thetaDecayRisk: 'LOW' | 'MODERATE' | 'HIGH' =
    daysToExpiry <= 2 || dailyThetaPct >= 0.05
      ? 'HIGH'
      : daysToExpiry <= 5 || dailyThetaPct >= 0.025
        ? 'MODERATE'
        : 'LOW';

  return {
    accepted: true,
    rejectionReason: null,
    underlyingAnalysis,
    optionContractAnalysis: {
      contractSymbol: `${sym} ${strike} ${optionType}`,
      expiry: chain.expiry,
      daysToExpiry,
      strike,
      optionType,
      lotSize,
      ltp: leg.ltp,
      bid,
      ask,
      spreadPercent,
      volume: leg.volume,
      oi: leg.oi,
      iv: typeof leg.iv === 'number' ? leg.iv : null,
      greeks: leg.greeks ?? null,
      optionStopLoss,
      optionTargets,
      thetaDecayRisk,
      source: chain.source,
      freshness: chain.freshness,
      quoteTimestamp: chain.timestamp,
    },
  };
}
