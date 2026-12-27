import { SetupDirection } from '@atp/types';
import { OhlcvBar, round2 } from './indicators';
import { MarketRegimeResult } from './market-regime.engine';
import { MtfConfirmationResult } from './mtf-confirmation.engine';

export type SignalExplanationDirection = 'BUY' | 'SELL' | 'HOLD';

export interface IndicatorContributionItem {
  name: string;
  value: string;
  points: number;
  status: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
}

export interface SignalExplanation {
  direction: SignalExplanationDirection;
  overallConfidenceScore: number;
  marketRegime: {
    trendRegime: string;
    volatilityRegime: string;
    reason: string;
  };
  trendConfirmation: string;
  indicatorContributions: IndicatorContributionItem[];
  multiTimeframeConfirmation: {
    alignment: string;
    summary: string;
    timeframes: Array<{ timeframe: string; direction: string; reason: string }>;
  } | null;
  volumeConfirmation: {
    relativeVolume: number | null;
    status: 'CONFIRMED' | 'WEAK' | 'UNAVAILABLE';
    detail: string;
  };
  supportAndResistance: {
    support: number[];
    resistance: number[];
  };
  entryPrice: number | null;
  stopLoss: number | null;
  targets: {
    target1: number | null;
    target2: number | null;
    target3: number | null;
  };
  riskRewardRatio: number | null;
  positionQuantity: number;
  reasonsSupporting: string[];
  reasonsAgainst: string[];
  invalidationConditions: string[];
  rejectionReason: string | null;
}

export function computeSupportAndResistance(closedBars: OhlcvBar[], price: number): {
  support: number[];
  resistance: number[];
} {
  if (closedBars.length < 10) return { support: [], resistance: [] };
  const last10 = closedBars.slice(-10);
  const last25 = closedBars.slice(-Math.min(25, closedBars.length));
  const last50 = closedBars.slice(-Math.min(50, closedBars.length));

  const lows = [
    round2(Math.min(...last10.map((b) => b.low))),
    round2(Math.min(...last25.map((b) => b.low))),
    round2(Math.min(...last50.map((b) => b.low))),
  ];
  const highs = [
    round2(Math.max(...last10.map((b) => b.high))),
    round2(Math.max(...last25.map((b) => b.high))),
    round2(Math.max(...last50.map((b) => b.high))),
  ];

  const support = [...new Set(lows.filter((v) => v <= price))].sort((a, b) => b - a);
  const resistance = [...new Set(highs.filter((v) => v >= price))].sort((a, b) => a - b);
  return { support, resistance };
}

export function buildSignalExplanation(params: {
  direction: SignalExplanationDirection;
  overallConfidenceScore: number;
  closedBars: OhlcvBar[];
  price: number;
  ema20: number | null;
  ema50: number | null;
  ema100?: number | null;
  supertrendDir?: 1 | -1 | null;
  adx?: number | null;
  rsi?: number | null;
  macdHist?: number | null;
  vwap?: number | null;
  atr?: number | null;
  relVol?: number | null;
  scoreComponents?: Record<string, number>;
  regime?: MarketRegimeResult | null;
  mtf?: MtfConfirmationResult;
  entryPrice?: number | null;
  stopLoss?: number | null;
  targets?: number[];
  riskRewardRatio?: number | null;
  invalidationConditions?: string[];
  rejectionReason?: string | null;
  riskBudget?: { capital: number; riskPerTradePercent: number };
}): SignalExplanation {
  const {
    direction,
    overallConfidenceScore,
    closedBars,
    price,
    ema20,
    ema50,
    ema100 = null,
    supertrendDir = null,
    adx = null,
    rsi = null,
    macdHist = null,
    vwap = null,
    atr = null,
    relVol = null,
    scoreComponents = {},
    regime = null,
    mtf,
    entryPrice = null,
    stopLoss = null,
    targets = [],
    riskRewardRatio = null,
    invalidationConditions = [],
    rejectionReason = null,
    riskBudget = { capital: 100000, riskPerTradePercent: 1 },
  } = params;

  const sr = computeSupportAndResistance(closedBars, price);

  const trendConfirmation =
    ema20 !== null && ema50 !== null
      ? `EMA20=₹${round2(ema20)} ${ema20 > ema50 ? '>' : '<'} EMA50=₹${round2(ema50)}` +
        (ema100 !== null ? `, EMA100=₹${round2(ema100)}` : '') +
        (supertrendDir !== null ? `, Supertrend=${supertrendDir === 1 ? 'BULLISH' : 'BEARISH'}` : '') +
        (adx !== null ? `, ADX(14)=${round2(adx)}` : '')
      : 'Trend indicators warming up';

  const indicatorContributions: IndicatorContributionItem[] = [];
  if (ema20 !== null && ema50 !== null) {
    indicatorContributions.push({
      name: 'EMA20/50/100',
      value: `${round2(ema20)} / ${round2(ema50)}${ema100 !== null ? ` / ${round2(ema100)}` : ''}`,
      points: scoreComponents.trend ?? 0,
      status: ema20 > ema50 ? 'BULLISH' : ema20 < ema50 ? 'BEARISH' : 'NEUTRAL',
    });
  }
  if (rsi !== null) {
    indicatorContributions.push({
      name: 'RSI(14)',
      value: `${round2(rsi)}`,
      points: scoreComponents.momentum ?? 0,
      status: rsi >= 52 ? 'BULLISH' : rsi <= 48 ? 'BEARISH' : 'NEUTRAL',
    });
  }
  if (macdHist !== null) {
    indicatorContributions.push({
      name: 'MACD Histogram',
      value: `${macdHist >= 0 ? '+' : ''}${round2(macdHist)}`,
      points: scoreComponents.momentum ?? 0,
      status: macdHist > 0 ? 'BULLISH' : macdHist < 0 ? 'BEARISH' : 'NEUTRAL',
    });
  }
  if (vwap !== null) {
    indicatorContributions.push({
      name: 'VWAP',
      value: `₹${round2(vwap)}`,
      points: scoreComponents.structure ?? 0,
      status: price > vwap ? 'BULLISH' : price < vwap ? 'BEARISH' : 'NEUTRAL',
    });
  }
  if (atr !== null) {
    indicatorContributions.push({
      name: 'ATR(14)',
      value: `₹${round2(atr)}`,
      points: scoreComponents.pullback ?? scoreComponents.structure ?? 0,
      status: 'NEUTRAL',
    });
  }

  const volumeStatus: 'CONFIRMED' | 'WEAK' | 'UNAVAILABLE' =
    relVol === null ? 'UNAVAILABLE' : relVol >= 0.85 ? 'CONFIRMED' : 'WEAK';
  const volumeConfirmation = {
    relativeVolume: relVol !== null ? round2(relVol) : null,
    status: volumeStatus,
    detail:
      relVol === null
        ? 'Relative volume unavailable (0 baseline volume)'
        : `${round2(relVol)}x vs 20-bar average (${volumeStatus})`,
  };

  let positionQuantity = 0;
  if (direction !== 'HOLD' && entryPrice !== null && stopLoss !== null) {
    const riskPerUnit = Math.abs(entryPrice - stopLoss);
    const maxRiskRupees = (riskBudget.capital * riskBudget.riskPerTradePercent) / 100;
    if (riskPerUnit > 0 && maxRiskRupees > 0) {
      positionQuantity = Math.max(0, Math.floor(maxRiskRupees / riskPerUnit));
    }
  }

  const reasonsSupporting: string[] = [];
  const reasonsAgainst: string[] = [];

  if (direction === SetupDirection.BUY) {
    if (ema20 !== null && ema50 !== null && ema20 > ema50) {
      reasonsSupporting.push(`EMA20 (₹${round2(ema20)}) is above EMA50 (₹${round2(ema50)})`);
    }
    if (supertrendDir === 1) reasonsSupporting.push('Supertrend(10,3) is BULLISH');
    if (vwap !== null && price > vwap) reasonsSupporting.push(`Price (₹${round2(price)}) holds above VWAP (₹${round2(vwap)})`);
    if (volumeStatus === 'CONFIRMED') reasonsSupporting.push(volumeConfirmation.detail);
    if (regime?.indexAligned === true) reasonsSupporting.push('Aligned with NIFTY/BANKNIFTY market index regime');
    if (mtf?.alignment === 'BULLISH' && !mtf.conflicting) reasonsSupporting.push(mtf.summary);

    if (regime?.indexAligned === false) reasonsAgainst.push('Counter-trend to NIFTY/BANKNIFTY index regime');
    if (regime?.volatilityRegime === 'HIGH_VOLATILITY') reasonsAgainst.push(`High volatility environment (${regime.metrics.atrPercent}% ATR)`);
    if (mtf?.conflicting) reasonsAgainst.push(`Multi-timeframe conflict detected (${mtf.summary})`);
    if (volumeStatus === 'WEAK') reasonsAgainst.push(volumeConfirmation.detail);
    if (rsi !== null && rsi > 62) reasonsAgainst.push(`RSI(14)=${round2(rsi)} approaching overbought zone`);
  } else if (direction === SetupDirection.SELL) {
    if (ema20 !== null && ema50 !== null && ema20 < ema50) {
      reasonsSupporting.push(`EMA20 (₹${round2(ema20)}) is below EMA50 (₹${round2(ema50)})`);
    }
    if (supertrendDir === -1) reasonsSupporting.push('Supertrend(10,3) is BEARISH');
    if (vwap !== null && price < vwap) reasonsSupporting.push(`Price (₹${round2(price)}) holds below VWAP (₹${round2(vwap)})`);
    if (volumeStatus === 'CONFIRMED') reasonsSupporting.push(volumeConfirmation.detail);
    if (regime?.indexAligned === true) reasonsSupporting.push('Aligned with NIFTY/BANKNIFTY market index regime');
    if (mtf?.alignment === 'BEARISH' && !mtf.conflicting) reasonsSupporting.push(mtf.summary);

    if (regime?.indexAligned === false) reasonsAgainst.push('Counter-trend to NIFTY/BANKNIFTY index regime');
    if (regime?.volatilityRegime === 'HIGH_VOLATILITY') reasonsAgainst.push(`High volatility environment (${regime.metrics.atrPercent}% ATR)`);
    if (mtf?.conflicting) reasonsAgainst.push(`Multi-timeframe conflict detected (${mtf.summary})`);
    if (volumeStatus === 'WEAK') reasonsAgainst.push(volumeConfirmation.detail);
    if (rsi !== null && rsi < 38) reasonsAgainst.push(`RSI(14)=${round2(rsi)} approaching oversold zone`);
  } else {
    if (rejectionReason) reasonsAgainst.push(rejectionReason);
    if (regime?.trendRegime === 'SIDEWAYS') reasonsAgainst.push(regime.reason);
  }

  return {
    direction,
    overallConfidenceScore,
    marketRegime: regime
      ? {
          trendRegime: regime.trendRegime,
          volatilityRegime: regime.volatilityRegime,
          reason: regime.reason,
        }
      : {
          trendRegime: 'UNAVAILABLE',
          volatilityRegime: 'UNAVAILABLE',
          reason: 'Insufficient bars for market regime detection',
        },
    trendConfirmation,
    indicatorContributions,
    multiTimeframeConfirmation: mtf
      ? {
          alignment: mtf.alignment,
          summary: mtf.summary,
          timeframes: mtf.explanations.map((e) => ({
            timeframe: e.timeframe,
            direction: e.direction,
            reason: e.reason,
          })),
        }
      : null,
    volumeConfirmation,
    supportAndResistance: sr,
    entryPrice,
    stopLoss,
    targets: {
      target1: targets[0] ?? null,
      target2: targets[1] ?? null,
      target3: targets[2] ?? null,
    },
    riskRewardRatio,
    positionQuantity,
    reasonsSupporting,
    reasonsAgainst,
    invalidationConditions,
    rejectionReason,
  };
}
