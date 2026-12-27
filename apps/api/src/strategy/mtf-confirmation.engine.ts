import { SetupDirection } from '@atp/types';
import { computeEma, OhlcvBar, round2 } from './indicators';

export type MtfTimeframe = '5m' | '15m' | '1h' | '1d';
export type MtfTrendDirection = 'BULLISH' | 'BEARISH' | 'NEUTRAL' | 'UNAVAILABLE';
export type MtfAlignment = 'BULLISH' | 'BEARISH' | 'NEUTRAL';
export type MtfStrategyKind = 'DIRECTIONAL' | 'SWING' | 'POSITIONAL';

export interface MtfStrategyConfig {
  weights: Record<MtfTimeframe, number>;
  alignedBonus: number;
  conflictPenalty: number;
  partialConflictPenalty: number;
}

export const DEFAULT_MTF_CONFIGS: Record<MtfStrategyKind, MtfStrategyConfig> = {
  DIRECTIONAL: {
    weights: { '5m': 0.15, '15m': 0.30, '1h': 0.30, '1d': 0.25 },
    alignedBonus: 4,
    conflictPenalty: 10,
    partialConflictPenalty: 5,
  },
  SWING: {
    weights: { '5m': 0.05, '15m': 0.15, '1h': 0.35, '1d': 0.45 },
    alignedBonus: 4,
    conflictPenalty: 10,
    partialConflictPenalty: 5,
  },
  POSITIONAL: {
    weights: { '5m': 0.0, '15m': 0.10, '1h': 0.30, '1d': 0.60 },
    alignedBonus: 4,
    conflictPenalty: 12,
    partialConflictPenalty: 6,
  },
};

const TIMEFRAME_MS: Record<MtfTimeframe, number> = {
  '5m': 5 * 60_000,
  '15m': 15 * 60_000,
  '1h': 60 * 60_000,
  '1d': 24 * 60 * 60_000,
};

export interface MtfTimeframeBreakdown {
  timeframe: MtfTimeframe;
  direction: MtfTrendDirection;
  weight: number;
  barCount: number;
  reason: string;
}

export interface MtfConfirmationResult {
  alignment: MtfAlignment;
  weightedScore: number;
  confidenceDelta: number;
  conflicting: boolean;
  explanations: MtfTimeframeBreakdown[];
  summary: string;
}

function filterValidAtTimestamp(
  bars: OhlcvBar[] | undefined,
  tf: MtfTimeframe,
  signalTimestampMs: number,
): OhlcvBar[] {
  if (!bars || bars.length === 0) return [];
  const tfMs = TIMEFRAME_MS[tf];
  const byTime = new Map<number, OhlcvBar>();
  for (const b of bars) {
    if (b.isClosed === false) continue;
    const t = new Date(b.openTime).getTime();
    if (!Number.isFinite(t)) continue;
    // Prevent look-ahead bias: bar must have closed at or before signalTimestampMs
    if (t + tfMs > signalTimestampMs) continue;
    if (
      !Number.isFinite(b.open) ||
      !Number.isFinite(b.high) ||
      !Number.isFinite(b.low) ||
      !Number.isFinite(b.close) ||
      b.close <= 0 ||
      b.high < b.low
    ) {
      continue;
    }
    byTime.set(t, b);
  }
  return [...byTime.entries()].sort((a, b) => a[0] - b[0]).map(([, bar]) => bar);
}

function detectSingleTimeframeTrend(
  bars: OhlcvBar[],
  tf: MtfTimeframe,
  weight: number,
): MtfTimeframeBreakdown {
  if (bars.length < 20) {
    return {
      timeframe: tf,
      direction: 'UNAVAILABLE',
      weight,
      barCount: bars.length,
      reason: `${tf}: UNAVAILABLE (${bars.length} closed bars < 20 required)`,
    };
  }

  const closes = bars.map((b) => b.close);
  const price = closes[closes.length - 1];
  const fastPeriod = bars.length >= 50 ? 20 : 9;
  const slowPeriod = bars.length >= 50 ? 50 : 20;
  const emaFast = computeEma(closes, fastPeriod);
  const emaSlow = computeEma(closes, slowPeriod);

  if (emaFast === null || emaSlow === null) {
    return {
      timeframe: tf,
      direction: 'UNAVAILABLE',
      weight,
      barCount: bars.length,
      reason: `${tf}: UNAVAILABLE (indicator warm-up incomplete)`,
    };
  }

  let direction: MtfTrendDirection = 'NEUTRAL';
  if (emaFast > emaSlow && price > emaFast) {
    direction = 'BULLISH';
  } else if (emaFast < emaSlow && price < emaFast) {
    direction = 'BEARISH';
  }

  return {
    timeframe: tf,
    direction,
    weight,
    barCount: bars.length,
    reason: `${tf}: ${direction} (EMA${fastPeriod}=₹${round2(emaFast)} vs EMA${slowPeriod}=₹${round2(emaSlow)}, Close=₹${round2(price)})`,
  };
}

export function evaluateMultiTimeframeConfirmation(
  candlesByTf: Partial<Record<MtfTimeframe, OhlcvBar[]>>,
  options: {
    strategyKind?: MtfStrategyKind;
    config?: Partial<MtfStrategyConfig>;
    tradeDirection?: SetupDirection;
    signalTimestamp?: string | Date;
  } = {},
): MtfConfirmationResult {
  const baseCfg = DEFAULT_MTF_CONFIGS[options.strategyKind ?? 'DIRECTIONAL'];
  const cfg: MtfStrategyConfig = {
    ...baseCfg,
    ...options.config,
    weights: { ...baseCfg.weights, ...options.config?.weights },
  };
  const signalMs = options.signalTimestamp ? new Date(options.signalTimestamp).getTime() : Date.now();

  const timeframes: MtfTimeframe[] = ['5m', '15m', '1h', '1d'];
  const explanations: MtfTimeframeBreakdown[] = timeframes.map((tf) => {
    const validBars = filterValidAtTimestamp(candlesByTf[tf], tf, signalMs);
    return detectSingleTimeframeTrend(validBars, tf, cfg.weights[tf] ?? 0);
  });

  let activeWeightSum = 0;
  let weightedSum = 0;
  let hasBull = false;
  let hasBear = false;

  for (const item of explanations) {
    if (item.direction === 'UNAVAILABLE' || item.weight <= 0) continue;
    activeWeightSum += item.weight;
    if (item.direction === 'BULLISH') {
      weightedSum += item.weight;
      hasBull = true;
    } else if (item.direction === 'BEARISH') {
      weightedSum -= item.weight;
      hasBear = true;
    }
  }

  const weightedScore = activeWeightSum > 0 ? round2(weightedSum / activeWeightSum) : 0;
  let alignment: MtfAlignment = 'NEUTRAL';
  if (weightedScore >= 0.35) alignment = 'BULLISH';
  else if (weightedScore <= -0.35) alignment = 'BEARISH';

  const conflicting = hasBull && hasBear;
  let confidenceDelta = 0;
  if (options.tradeDirection) {
    const wantBull = options.tradeDirection === SetupDirection.BUY;
    if ((wantBull && alignment === 'BEARISH') || (!wantBull && alignment === 'BULLISH')) {
      confidenceDelta = -cfg.conflictPenalty;
    } else if ((wantBull && alignment === 'BULLISH') || (!wantBull && alignment === 'BEARISH')) {
      confidenceDelta = conflicting ? -cfg.partialConflictPenalty : cfg.alignedBonus;
    } else if (conflicting || alignment === 'NEUTRAL') {
      confidenceDelta = activeWeightSum > 0 ? -cfg.partialConflictPenalty : 0;
    }
  }

  const tfSummary = explanations.map((e) => `${e.timeframe}=${e.direction}`).join(', ');
  const summary = `MTF Alignment ${alignment} (score=${weightedScore}, ${tfSummary})`;

  return {
    alignment,
    weightedScore,
    confidenceDelta,
    conflicting,
    explanations,
    summary,
  };
}
