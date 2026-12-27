import { SetupDirection } from '@atp/types';
import { computeAtr, computeEma, OhlcvBar, round2 } from './indicators';
import { computeAdx } from './indicators-extended';

export type TrendRegime =
  | 'STRONG_BULLISH'
  | 'WEAK_BULLISH'
  | 'SIDEWAYS'
  | 'WEAK_BEARISH'
  | 'STRONG_BEARISH';

export type VolatilityRegime = 'HIGH_VOLATILITY' | 'NORMAL_VOLATILITY' | 'LOW_VOLATILITY';

export interface RegimeThresholds {
  strongAdx: number;
  weakAdx: number;
  highVolAtrPct: number;
  lowVolAtrPct: number;
  atrRatioHigh: number;
  atrRatioLow: number;
  indexAlignmentBonus: number;
  indexMismatchPenalty: number;
}

export const DEFAULT_REGIME_THRESHOLDS: RegimeThresholds = {
  strongAdx: 25,
  weakAdx: 18,
  highVolAtrPct: 0.025,
  lowVolAtrPct: 0.008,
  atrRatioHigh: 1.35,
  atrRatioLow: 0.75,
  indexAlignmentBonus: 5,
  indexMismatchPenalty: 8,
};

export interface MarketRegimeResult {
  trendRegime: TrendRegime;
  volatilityRegime: VolatilityRegime;
  reason: string;
  confidenceDelta: number;
  indexAligned: boolean | null;
  metrics: {
    ema20: number;
    ema50: number;
    ema100: number;
    adx: number | null;
    atrPercent: number;
    atrRatio: number;
    structure: 'HH_HL' | 'LH_LL' | 'MIXED';
  };
}

function classifyStructure(bars: OhlcvBar[]): 'HH_HL' | 'LH_LL' | 'MIXED' {
  if (bars.length < 16) return 'MIXED';
  const prevWindow = bars.slice(-16, -6);
  const currWindow = bars.slice(-6);
  const prevHigh = Math.max(...prevWindow.map((b) => b.high));
  const prevLow = Math.min(...prevWindow.map((b) => b.low));
  const currHigh = Math.max(...currWindow.map((b) => b.high));
  const currLow = Math.min(...currWindow.map((b) => b.low));

  if (currHigh > prevHigh && currLow >= prevLow) return 'HH_HL';
  if (currLow < prevLow && currHigh <= prevHigh) return 'LH_LL';
  return 'MIXED';
}

export function detectMarketRegime(
  closedBars: OhlcvBar[],
  options: {
    thresholds?: Partial<RegimeThresholds>;
    indexTrendRegime?: TrendRegime;
    tradeDirection?: SetupDirection;
  } = {},
): MarketRegimeResult | null {
  if (closedBars.length < 52) return null;
  const cfg: RegimeThresholds = { ...DEFAULT_REGIME_THRESHOLDS, ...options.thresholds };

  const closes = closedBars.map((b) => b.close);
  const last = closedBars[closedBars.length - 1];
  const price = last.close;
  const ema20 = computeEma(closes, 20);
  const ema50 = computeEma(closes, 50);
  const ema100 = closedBars.length >= 100 ? computeEma(closes, 100) : ema50;
  const atr = computeAtr(closedBars, 14);
  const atrPrior = closedBars.length >= 35 ? computeAtr(closedBars.slice(0, -14), 14) : atr;
  const adxSeries = computeAdx(closedBars, 14);
  const adxRaw = adxSeries[adxSeries.length - 1];
  const adx = typeof adxRaw === 'number' && Number.isFinite(adxRaw) ? adxRaw : null;

  if (ema20 === null || ema50 === null || ema100 === null || atr === null || price <= 0) {
    return null;
  }

  const atrPercent = atr / price;
  const atrRatio = atrPrior && atrPrior > 0 ? round2(atr / atrPrior) : 1;
  const structure = classifyStructure(closedBars);

  // 1) Volatility classification
  let volatilityRegime: VolatilityRegime = 'NORMAL_VOLATILITY';
  if (atrPercent >= cfg.highVolAtrPct || atrRatio >= cfg.atrRatioHigh) {
    volatilityRegime = 'HIGH_VOLATILITY';
  } else if (atrPercent <= cfg.lowVolAtrPct || atrRatio <= cfg.atrRatioLow) {
    volatilityRegime = 'LOW_VOLATILITY';
  }

  // 2) Trend regime classification (EMA alignment + ADX + price structure)
  const bullEmaFull = ema20 > ema50 && ema50 >= ema100 && price > ema50;
  const bearEmaFull = ema20 < ema50 && ema50 <= ema100 && price < ema50;
  const bullEmaPartial = ema20 > ema50 && price >= ema50;
  const bearEmaPartial = ema20 < ema50 && price <= ema50;

  let trendRegime: TrendRegime = 'SIDEWAYS';
  if (adx !== null && adx < cfg.weakAdx && structure === 'MIXED') {
    trendRegime = 'SIDEWAYS';
  } else if (bullEmaFull && (adx === null || adx >= cfg.strongAdx) && structure === 'HH_HL') {
    trendRegime = 'STRONG_BULLISH';
  } else if (bearEmaFull && (adx === null || adx >= cfg.strongAdx) && structure === 'LH_LL') {
    trendRegime = 'STRONG_BEARISH';
  } else if (bullEmaPartial && (adx === null || adx >= cfg.weakAdx || structure === 'HH_HL')) {
    trendRegime = 'WEAK_BULLISH';
  } else if (bearEmaPartial && (adx === null || adx >= cfg.weakAdx || structure === 'LH_LL')) {
    trendRegime = 'WEAK_BEARISH';
  } else {
    trendRegime = 'SIDEWAYS';
  }

  // 3) Index trend confidence adjustment (avoids duplicate EMA/ADX/ATR scoring)
  let confidenceDelta = 0;
  let indexAligned: boolean | null = null;
  if (options.indexTrendRegime && options.tradeDirection) {
    const idxBull = options.indexTrendRegime === 'STRONG_BULLISH' || options.indexTrendRegime === 'WEAK_BULLISH';
    const idxBear = options.indexTrendRegime === 'STRONG_BEARISH' || options.indexTrendRegime === 'WEAK_BEARISH';
    if (options.tradeDirection === SetupDirection.BUY) {
      if (idxBull) {
        confidenceDelta = cfg.indexAlignmentBonus;
        indexAligned = true;
      } else if (idxBear) {
        confidenceDelta = -cfg.indexMismatchPenalty;
        indexAligned = false;
      }
    } else {
      if (idxBear) {
        confidenceDelta = cfg.indexAlignmentBonus;
        indexAligned = true;
      } else if (idxBull) {
        confidenceDelta = -cfg.indexMismatchPenalty;
        indexAligned = false;
      }
    }
  }

  const adxDesc = adx !== null ? `ADX(14)=${round2(adx)}` : 'ADX=warming';
  const idxDesc =
    options.indexTrendRegime !== undefined
      ? ` · Index=${options.indexTrendRegime}${indexAligned === true ? ' (aligned)' : indexAligned === false ? ' (counter-trend)' : ''}`
      : '';
  const reason = `Regime ${trendRegime} / ${volatilityRegime}: EMA20/50/100=${round2(ema20)}/${round2(ema50)}/${round2(ema100)}, ${adxDesc}, ATR%=${round2(atrPercent * 100)}% (${atrRatio}x), Structure=${structure}${idxDesc}`;

  return {
    trendRegime,
    volatilityRegime,
    reason,
    confidenceDelta,
    indexAligned,
    metrics: {
      ema20: round2(ema20),
      ema50: round2(ema50),
      ema100: round2(ema100),
      adx,
      atrPercent: round2(atrPercent * 100),
      atrRatio,
      structure,
    },
  };
}
