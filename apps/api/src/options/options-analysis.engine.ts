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

  // 4) Resolve actual available contract from chain (prefer ~0.55 delta or nearest ATM)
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

  const best = candidates.reduce((acc, cur) => {
    const curDelta = cur.leg.greeks ? Math.abs(cur.leg.greeks.delta) : null;
    const accDelta = acc.leg.greeks ? Math.abs(acc.leg.greeks.delta) : null;
    if (curDelta !== null && accDelta !== null) {
      return Math.abs(curDelta - 0.55) < Math.abs(accDelta - 0.55) ? cur : acc;
    }
    return Math.abs(cur.strike - spotPrice) < Math.abs(acc.strike - spotPrice) ? cur : acc;
  });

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
