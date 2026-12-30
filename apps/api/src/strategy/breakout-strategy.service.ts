import { Injectable, Optional } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { DataFreshness, OptionType, SetupDirection } from '@atp/types';
import { SignalEvaluation, SignalEvaluationDocument } from '../database/schemas/signal-evaluation.schema';
import {
  computeAtr,
  computeEma,
  computeRelativeVolume,
  computeVwap,
  OhlcvBar,
  round2,
} from './indicators';
import { computeAdx, computeMacd, computeRsi, computeSupertrend } from './indicators-extended';
import { detectMarketRegime, RegimeThresholds, TrendRegime } from './market-regime.engine';
import {
  evaluateMultiTimeframeConfirmation,
  MtfConfirmationResult,
  MtfStrategyConfig,
  MtfTimeframe,
} from './mtf-confirmation.engine';
import { buildSignalExplanation, SignalExplanation } from './signal-explanation.engine';

export interface BreakoutEvaluationResult {
  band: 'CANDIDATE' | 'WATCH' | 'REJECTED';
  score: number;
  scoreComponents: {
    trend: number;
    breakout: number;
    volume: number;
    momentum: number;
    marketAlignment: number;
    riskReward: number;
  };
  passedRules: string[];
  rejectedReasons: string[];
  levels?: {
    entry: number;
    stop: number;
    target1: number;
    target2: number;
    riskReward: number;
  };
  metrics: {
    ema20: number | null;
    ema50: number | null;
    vwap: number | null;
    atr14: number | null;
    relativeVolume: number | null;
    priorHigh20: number | null;
  };
}

@Injectable()
export class BreakoutStrategyService {
  constructor(
    @Optional()
    @InjectModel(SignalEvaluation.name)
    private readonly evaluationModel?: Model<SignalEvaluationDocument>,
  ) {}

  evaluateBullishBreakout(
    rawBars: OhlcvBar[],
    options: {
      feedFreshness?: DataFreshness;
      lookback?: number;
      volumeMultiplier?: number;
      marketAligned?: boolean;
    } = {},
  ): BreakoutEvaluationResult {
    const lookback = options.lookback ?? 20;
    const volumeMultiplier = options.volumeMultiplier ?? 1.5;
    const closedBars = rawBars.filter((b) => b.isClosed !== false);

    const passedRules: string[] = [];
    const rejectedReasons: string[] = [];

    if (options.feedFreshness === DataFreshness.STALE) {
      rejectedReasons.push('STALE_FEED');
    } else {
      passedRules.push('FRESH_FEED');
    }

    if (closedBars.length < Math.max(50, lookback + 1)) {
      rejectedReasons.push('INSUFFICIENT_LOOKBACK');
      return {
        band: 'REJECTED',
        score: 0,
        scoreComponents: { trend: 0, breakout: 0, volume: 0, momentum: 0, marketAlignment: 0, riskReward: 0 },
        passedRules,
        rejectedReasons,
        metrics: { ema20: null, ema50: null, vwap: null, atr14: null, relativeVolume: null, priorHigh20: null },
      };
    }

    const closes = closedBars.map((b) => b.close);
    const volumes = closedBars.map((b) => b.volume);
    const currentBar = closedBars[closedBars.length - 1];
    const priorLookbackBars = closedBars.slice(closedBars.length - 1 - lookback, closedBars.length - 1);

    const ema20 = computeEma(closes, 20);
    const ema50 = computeEma(closes, 50);
    const vwap = computeVwap(closedBars.slice(-lookback));
    const atr14 = computeAtr(closedBars, 14);
    const relativeVolume = computeRelativeVolume(volumes, lookback);
    const priorHigh20 = round2(Math.max(...priorLookbackBars.map((b) => b.high)));

    const trendPass = ema20 !== null && ema50 !== null && ema20 > ema50;
    if (trendPass) passedRules.push('EMA20_ABOVE_EMA50');
    else rejectedReasons.push('EMA_TREND_NOT_ALIGNED');

    const vwapPass = vwap !== null && currentBar.close > vwap;
    if (vwapPass) passedRules.push('CLOSE_ABOVE_VWAP');
    else rejectedReasons.push('CLOSE_BELOW_VWAP');

    const breakoutPass = currentBar.close > priorHigh20;
    if (breakoutPass) passedRules.push('CLOSE_ABOVE_PRIOR_20_HIGH');
    else rejectedReasons.push('NO_BREAKOUT_ABOVE_PRIOR_HIGH');

    const volumePass = relativeVolume !== null && relativeVolume >= volumeMultiplier;
    if (volumePass) passedRules.push('VOLUME_EXPANSION');
    else rejectedReasons.push('INSUFFICIENT_VOLUME');

    const entry = round2(currentBar.close);
    const structureLow = round2(Math.min(...closedBars.slice(-5).map((b) => b.low)));
    const stop = structureLow < entry ? structureLow : round2(entry - (atr14 ?? entry * 0.01));
    const risk = round2(entry - stop);
    const target1 = round2(entry + 2 * risk);
    const target2 = round2(entry + 3 * risk);

    const validStop = risk > 0 && stop < entry && entry < target1;
    if (validStop) passedRules.push('VALID_STOP_AND_TARGETS');
    else rejectedReasons.push('INVALID_STOP_DISTANCE');

    const scoreComponents = {
      trend: trendPass ? 20 : 0,
      breakout: breakoutPass ? 25 : 0,
      volume: volumePass ? 20 : 0,
      momentum: vwapPass ? 15 : 0,
      marketAlignment: options.marketAligned !== false ? 10 : 0,
      riskReward: validStop ? 10 : 0,
    };

    const score =
      scoreComponents.trend +
      scoreComponents.breakout +
      scoreComponents.volume +
      scoreComponents.momentum +
      scoreComponents.marketAlignment +
      scoreComponents.riskReward;

    const hardGateFailed =
      options.feedFreshness === DataFreshness.STALE || !validStop || !breakoutPass;
    const band: 'CANDIDATE' | 'WATCH' | 'REJECTED' = hardGateFailed
      ? 'REJECTED'
      : score >= 80
        ? 'CANDIDATE'
        : score >= 65
          ? 'WATCH'
          : 'REJECTED';

    return {
      band,
      score,
      scoreComponents,
      passedRules,
      rejectedReasons,
      levels: validStop
        ? { entry, stop, target1, target2, riskReward: 2 }
        : undefined,
      metrics: { ema20, ema50, vwap, atr14, relativeVolume, priorHigh20 },
    };
  }

  async persistEvaluation(params: {
    strategyId: string;
    instrumentId: string;
    interval: string;
    barCloseTime: Date;
    result: BreakoutEvaluationResult;
  }): Promise<void> {
    if (!this.evaluationModel) return;
    await this.evaluationModel.updateOne(
      {
        strategyId: params.strategyId,
        instrumentId: params.instrumentId,
        interval: params.interval,
        barCloseTime: params.barCloseTime,
      },
      {
        $setOnInsert: {
          strategyId: params.strategyId,
          instrumentId: params.instrumentId,
          interval: params.interval,
          barCloseTime: params.barCloseTime,
          inputRefs: [`candles:${params.instrumentId}:${params.interval}`],
          metrics: params.result.metrics,
          passedRules: params.result.passedRules,
          rejectedReasons: params.result.rejectedReasons,
          band: params.result.band,
          score: params.result.score,
          evaluatedAt: new Date(),
        },
      },
      { upsert: true },
    );
  }

  /** Validates, deduplicates, and chronologically sorts OHLCV bars. */
  private sanitizeBars(rawBars: OhlcvBar[]): OhlcvBar[] {
    const byTime = new Map<number, OhlcvBar>();
    for (const b of rawBars) {
      if (b.isClosed === false) continue;
      const t = new Date(b.openTime).getTime();
      if (!Number.isFinite(t)) continue;
      if (
        !Number.isFinite(b.open) ||
        !Number.isFinite(b.high) ||
        !Number.isFinite(b.low) ||
        !Number.isFinite(b.close) ||
        !Number.isFinite(b.volume) ||
        b.open <= 0 ||
        b.high <= 0 ||
        b.low <= 0 ||
        b.close <= 0 ||
        b.volume < 0 ||
        b.high < b.low ||
        b.high < Math.max(b.open, b.close) ||
        b.low > Math.min(b.open, b.close)
      ) {
        continue;
      }
      byTime.set(t, b);
    }
    return [...byTime.entries()].sort((a, b) => a[0] - b[0]).map(([, bar]) => bar);
  }

  evaluateDirectionalSetup(
    rawBars: OhlcvBar[],
    symbol: string,
    htfDirection?: SetupDirection,
    options?: {
      indexTrendRegime?: TrendRegime;
      regimeThresholds?: Partial<RegimeThresholds>;
      mtfCandles?: Partial<Record<MtfTimeframe, OhlcvBar[]>>;
      mtfConfig?: Partial<MtfStrategyConfig>;
      signalTimestamp?: string | Date;
    },
  ): {
    symbol: string;
    direction: SetupDirection;
    strategyType: string;
    score: number;
    scoreComponents: { trend: number; momentum: number; volume: number; structure: number };
    entryZone: { min: number; max: number };
    stopLoss: number;
    targets: number[];
    riskReward: number;
    rationale: string[];
    invalidationCondition: string;
    mtfConfirmation?: MtfConfirmationResult;
    explanation: SignalExplanation;
    legs: Array<{
      symbol: string;
      optionType: OptionType;
      strike: number;
      expiry: string;
      side: SetupDirection;
      indicativePremium: number;
      lotSize: number;
    }>;
  } | null {
    const closed = this.sanitizeBars(rawBars);
    if (closed.length < 52) return null;

    const closes = closed.map((b) => b.close);
    const last = closed[closed.length - 1];
    const ema20 = computeEma(closes, 20);
    const ema50 = computeEma(closes, 50);
    const ema50_5Back = closes.length >= 55 ? computeEma(closes.slice(0, -5), 50) : computeEma(closes.slice(0, -1), 50);
    const ema100 = closes.length >= 100 ? computeEma(closes, 100) : ema50;
    const vwap = computeVwap(closed.slice(-20));
    const atr = computeAtr(closed, 14);
    const isSpotIndex = symbol === 'NIFTY' || symbol === 'BANKNIFTY' || symbol === 'FINNIFTY' || symbol === 'MIDCPNIFTY';
    const relVol = computeRelativeVolume(closed.map((b) => b.volume), 20);
    const rsiSeries = computeRsi(closes, 14);
    const rsiRaw = rsiSeries[rsiSeries.length - 1];
    const rsi = typeof rsiRaw === 'number' && Number.isFinite(rsiRaw) ? rsiRaw : null;
    const adxSeries = computeAdx(closed, 14);
    const adxRaw = adxSeries[adxSeries.length - 1];
    const adx = typeof adxRaw === 'number' && Number.isFinite(adxRaw) ? adxRaw : null;
    const stSeries = computeSupertrend(closed, 10, 3);
    const supertrend = stSeries[stSeries.length - 1] ?? null;
    const macd = computeMacd(closes);
    const macdHist = macd.hist[macd.hist.length - 1] ?? 0;
    const macdHistPrev = macd.hist[macd.hist.length - 2] ?? 0;
    if (
      ema20 === null ||
      ema50 === null ||
      ema50_5Back === null ||
      ema100 === null ||
      atr === null ||
      atr <= 0 ||
      (!isSpotIndex && relVol === null)
    ) {
      return null;
    }

    const price = last.close;
    const effectiveVwap = vwap ?? ema20;
    const barRange = Math.max(0.01, last.high - last.low);
    const bodyRatio = Math.abs(last.close - last.open) / barRange;

    // P0-aligned Trend-Pullback Value Confluence:
    // 1) Dominant trend: EMA20 > EMA50 >= EMA100 (BUY) or EMA20 < EMA50 <= EMA100 (SELL) + ADX >= 18 when available
    // 2) Pullback value zone near EMA20 (-0.8 ATR to +0.8 ATR) + VWAP alignment
    // 3) Hard relative-volume gate (relVol >= 0.85 for equities; spot indices allow missing volume)
    // 4) Reversal candle close in trend direction with RSI 42-60 (BUY) / 40-58 (SELL)
    const adxPass = adx === null || adx >= 18;
    const volPass = isSpotIndex ? (relVol === null || relVol >= 0.85) : relVol! >= 0.85;
    const buyEligible =
      (!htfDirection || htfDirection === SetupDirection.BUY) &&
      ema20 > ema50 &&
      ema50 >= ema100 &&
      ema50 >= ema50_5Back &&
      adxPass &&
      supertrend?.direction === 1 &&
      price > effectiveVwap &&
      price >= ema20 - 0.8 * atr &&
      price <= ema20 + 0.8 * atr &&
      last.close > last.open &&
      volPass &&
      rsi !== null &&
      rsi >= 42 &&
      rsi <= 60 &&
      macdHist >= macdHistPrev;

    const sellEligible =
      (!htfDirection || htfDirection === SetupDirection.SELL) &&
      ema20 < ema50 &&
      ema50 <= ema100 &&
      ema50 <= ema50_5Back &&
      adxPass &&
      supertrend?.direction === -1 &&
      price < effectiveVwap &&
      price <= ema20 + 0.8 * atr &&
      price >= ema20 - 0.8 * atr &&
      last.close < last.open &&
      volPass &&
      rsi !== null &&
      rsi <= 58 &&
      rsi >= 40 &&
      macdHist <= macdHistPrev;

    if (!buyEligible && !sellEligible) return null;

    const isBuy = buyEligible;
    const regime = detectMarketRegime(closed, {
      thresholds: options?.regimeThresholds,
      indexTrendRegime: options?.indexTrendRegime,
      tradeDirection: isBuy ? SetupDirection.BUY : SetupDirection.SELL,
    });
    if (regime?.trendRegime === 'SIDEWAYS') return null;

    // Continuous bounded component scores summing to max 100 (all gated indicators contribute)
    const emaSpreadAtr = Math.abs(ema20 - ema50) / atr;
    const macroSpreadAtr = Math.abs(ema50 - ema100) / atr;
    const trendScore = Math.min(30, Math.round(14 + Math.min(10, emaSpreadAtr * 3.5) + Math.min(6, macroSpreadAtr * 2)));
    const macdAccel = isBuy ? macdHist > 0 && macdHist > macdHistPrev : macdHist < 0 && macdHist < macdHistPrev;
    const rsiCentered = 1 - Math.min(1, Math.abs(rsi! - 50) / 15);
    const momentumScore = Math.min(25, Math.round((macdAccel ? 15 : 10) + rsiCentered * 10));
    const volScore = relVol !== null ? Math.min(25, Math.round(10 + Math.min(15, (relVol - 0.85) * 15))) : 12;
    const vwapBonus = Math.abs(price - effectiveVwap) <= 1.5 * atr ? 4 : 2;
    const distScore = Math.max(0, 10 - Math.round((Math.abs(price - ema20) / atr) * 7));
    const structScore = Math.min(20, distScore + vwapBonus + (bodyRatio >= 0.45 ? 6 : 3));

    const mtf = options?.mtfCandles
      ? evaluateMultiTimeframeConfirmation(options.mtfCandles, {
          strategyKind: 'DIRECTIONAL',
          config: options.mtfConfig,
          tradeDirection: isBuy ? SetupDirection.BUY : SetupDirection.SELL,
          signalTimestamp: options.signalTimestamp ?? last.openTime,
        })
      : undefined;

    const baseScore = trendScore + momentumScore + volScore + structScore;
    const score = Math.max(0, Math.min(100, baseScore + (regime?.confidenceDelta ?? 0) + (mtf?.confidenceDelta ?? 0)));
    if (score < 70) return null;

    const stLabel = supertrend?.direction === 1 ? 'BULLISH' : 'BEARISH';
    const isIndex = /^(NIFTY|BANKNIFTY|FINNIFTY|SENSEX|MIDCP50|\^NSE)/i.test(symbol.trim());
    const rawRiskDist = Math.max(1.5 * atr, price * 0.008);
    const riskDist = isIndex ? Math.min(rawRiskDist, price * 0.01) : Math.min(rawRiskDist, price * 0.025);
    const strikeStep = price < 300 ? 5 : price < 1000 ? 10 : price < 3000 ? 20 : price < 6000 ? 50 : 100;
    const optionType = isBuy ? OptionType.CE : OptionType.PE;
    const expectedMovePct = (riskDist / Math.max(1, price)) * 100;
    // Prefer 1-step OTM for higher ROI on strong conviction/move, else nearest ATM for balanced delta
    const strike =
      expectedMovePct >= 2.5 || score >= 85
        ? isBuy
          ? Math.ceil(price / strikeStep) * strikeStep
          : Math.floor(price / strikeStep) * strikeStep
        : Math.round(price / strikeStep) * strikeStep;
    const intrinsic = Math.max(0, isBuy ? price - strike : strike - price);
    const indicativePremium = round2(intrinsic + atr * 0.85);
    const expiryDate = new Date(Date.now() + 14 * 24 * 60 * 60_000).toISOString().slice(0, 10);
    const optionLeg = {
      symbol: `${symbol} ${strike} ${optionType}`,
      optionType,
      strike,
      expiry: expiryDate,
      side: SetupDirection.BUY,
      indicativePremium,
      lotSize: 1,
    };

    const macdFormatted = macdHist >= 0 ? `+${round2(macdHist)}` : `${round2(macdHist)}`;
    const volText = relVol !== null ? `${round2(relVol)}x relative volume` : 'Index spot (no cash volume)';
    const adxText = adx !== null ? ` · ADX(14)=${round2(adx)}` : '';
    if (isBuy) {
      const entryZone = { min: round2(price - 0.25 * atr), max: round2(price + 0.15 * atr) };
      // Anchor SL and targets to worst-case entry edge (entryZone.max) so T1 >= 1.0R holds across the full entry zone
      const stopLoss = round2(entryZone.min - riskDist);
      const worstEntry = entryZone.max;
      const r = Math.max(0.01, worstEntry - stopLoss);
      const targets = [round2(worstEntry + 1.0 * r), round2(worstEntry + 1.6 * r), round2(worstEntry + 2.2 * r)];
      const actualRR = round2((targets[1] - worstEntry) / r);
      const invalidation = `Close below ₹${stopLoss} invalidates bullish setup`;
      const explanation = buildSignalExplanation({
        direction: SetupDirection.BUY,
        overallConfidenceScore: score,
        closedBars: closed,
        price,
        ema20,
        ema50,
        ema100,
        supertrendDir: supertrend?.direction ?? null,
        adx,
        rsi,
        macdHist,
        vwap: effectiveVwap,
        atr,
        relVol,
        scoreComponents: { trend: trendScore, momentum: momentumScore, volume: volScore, structure: structScore },
        regime,
        mtf,
        entryPrice: price,
        stopLoss,
        targets,
        riskRewardRatio: actualRR,
        invalidationConditions: [invalidation],
      });
      return {
        symbol,
        direction: SetupDirection.BUY,
        strategyType: 'Trend-Pullback Confluence (EMA20/50/100 + VWAP + Supertrend + MACD + RSI)',
        score,
        scoreComponents: { trend: trendScore, momentum: momentumScore, volume: volScore, structure: structScore },
        entryZone,
        stopLoss,
        targets,
        riskReward: actualRR,
        rationale: [
          ...(regime ? [regime.reason] : []),
          ...(mtf ? [mtf.summary, ...mtf.explanations.map((e) => e.reason)] : []),
          `Estimated Option Reference: ${symbol} ${strike} CE (model-derived estimate, not live chain quote)`,
          `Trend Aligned: EMA20 (₹${round2(ema20)}) > EMA50 (₹${round2(ema50)}) >= EMA100 (₹${round2(ema100)}) · ${stLabel} Supertrend${adxText}`,
          `Value & Momentum: Price (₹${round2(price)}) > VWAP (₹${round2(effectiveVwap)}) · MACD Hist ${macdFormatted} · RSI(14) = ${round2(rsi!)}`,
          `Volume & Risk: ${volText} · ATR(14) = ₹${round2(atr)} · T2 R:R = ${actualRR}:1`,
        ],
        invalidationCondition: invalidation,
        mtfConfirmation: mtf,
        explanation,
        legs: [optionLeg],
      };
    }

    const entryZone = { min: round2(price - 0.15 * atr), max: round2(price + 0.25 * atr) };
    // Anchor SL and targets to worst-case entry edge (entryZone.min) so T1 >= 1.0R holds across the full entry zone
    const stopLoss = round2(entryZone.max + riskDist);
    const worstEntry = entryZone.min;
    const r = Math.max(0.01, stopLoss - worstEntry);
    const targets = [round2(worstEntry - 1.0 * r), round2(worstEntry - 1.6 * r), round2(worstEntry - 2.2 * r)];
    const actualRR = round2((worstEntry - targets[1]) / r);
    const invalidation = `Close above ₹${stopLoss} invalidates bearish setup`;
    const explanation = buildSignalExplanation({
      direction: SetupDirection.SELL,
      overallConfidenceScore: score,
      closedBars: closed,
      price,
      ema20,
      ema50,
      ema100,
      supertrendDir: supertrend?.direction ?? null,
      adx,
      rsi,
      macdHist,
      vwap: effectiveVwap,
      atr,
      relVol,
      scoreComponents: { trend: trendScore, momentum: momentumScore, volume: volScore, structure: structScore },
      regime,
      mtf,
      entryPrice: price,
      stopLoss,
      targets,
      riskRewardRatio: actualRR,
      invalidationConditions: [invalidation],
    });
    return {
      symbol,
      direction: SetupDirection.SELL,
      strategyType: 'Trend-Pullback Confluence (EMA20/50/100 + VWAP + Supertrend + MACD + RSI)',
      score,
      scoreComponents: { trend: trendScore, momentum: momentumScore, volume: volScore, structure: structScore },
      entryZone,
      stopLoss,
      targets,
      riskReward: actualRR,
      rationale: [
        ...(regime ? [regime.reason] : []),
        ...(mtf ? [mtf.summary, ...mtf.explanations.map((e) => e.reason)] : []),
        `Estimated Option Reference: ${symbol} ${strike} PE (model-derived estimate, not live chain quote)`,
        `Trend Aligned: EMA20 (₹${round2(ema20)}) < EMA50 (₹${round2(ema50)}) <= EMA100 (₹${round2(ema100)}) · ${stLabel} Supertrend${adxText}`,
        `Value & Momentum: Price (₹${round2(price)}) < VWAP (₹${round2(effectiveVwap)}) · MACD Hist ${macdFormatted} · RSI(14) = ${round2(rsi!)}`,
        `Volume & Risk: ${volText} · ATR(14) = ₹${round2(atr)} · T2 R:R = ${actualRR}:1`,
      ],
      invalidationCondition: invalidation,
      mtfConfirmation: mtf,
      explanation,
      legs: [optionLeg],
    };
  }

  /**
   * Multi-day Swing Trade evaluator (3–15 days hold):
   * Looks for healthy pullbacks to EMA20 inside an established EMA20/50 + Supertrend trend with reversal candle.
   */
  evaluateSwingSetup(
    rawBars: OhlcvBar[],
    symbol: string,
    options?: {
      indexTrendRegime?: TrendRegime;
      regimeThresholds?: Partial<RegimeThresholds>;
      mtfCandles?: Partial<Record<MtfTimeframe, OhlcvBar[]>>;
      mtfConfig?: Partial<MtfStrategyConfig>;
      signalTimestamp?: string | Date;
    },
  ): {
    symbol: string;
    direction: SetupDirection;
    strategyType: string;
    score: number;
    scoreComponents: { trend: number; pullback: number; momentum: number; volume: number };
    entryZone: { min: number; max: number };
    stopLoss: number;
    targets: number[];
    riskReward: number;
    rationale: string[];
    invalidationCondition: string;
    mtfConfirmation?: MtfConfirmationResult;
    explanation: SignalExplanation;
    legs: Array<{
      symbol: string;
      optionType: OptionType;
      strike: number;
      expiry: string;
      side: SetupDirection;
      indicativePremium: number;
      lotSize: number;
    }>;
  } | null {
    const closed = this.sanitizeBars(rawBars);
    if (closed.length < 52) return null;

    const closes = closed.map((b) => b.close);
    const last = closed[closed.length - 1];
    const ema20 = computeEma(closes, 20);
    const ema50 = computeEma(closes, 50);
    const ema50Prev = computeEma(closes.slice(0, -1), 50);
    const atr = computeAtr(closed, 14);
    const relVol = computeRelativeVolume(closed.map((b) => b.volume), 20);
    const rsiSeries = computeRsi(closes, 14);
    const rsiRaw = rsiSeries[rsiSeries.length - 1];
    const rsi = typeof rsiRaw === 'number' && Number.isFinite(rsiRaw) ? rsiRaw : null;
    const stSeries = computeSupertrend(closed, 10, 3);
    const supertrend = stSeries[stSeries.length - 1] ?? null;
    const macd = computeMacd(closes);
    const macdHist = macd.hist[macd.hist.length - 1] ?? 0;
    const macdHistPrev = macd.hist[macd.hist.length - 2] ?? 0;
    if (ema20 === null || ema50 === null || ema50Prev === null || atr === null || atr <= 0 || rsi === null || relVol === null) {
      return null;
    }

    const price = last.close;
    const distAtr = Math.abs(price - ema20) / atr;
    const buySwing =
      ema20 > ema50 &&
      ema50 >= ema50Prev &&
      supertrend?.direction === 1 &&
      distAtr <= 1.5 &&
      last.close > last.open &&
      rsi >= 45 &&
      rsi <= 65 &&
      macdHist >= macdHistPrev;

    const sellSwing =
      ema20 < ema50 &&
      ema50 <= ema50Prev &&
      supertrend?.direction === -1 &&
      distAtr <= 1.5 &&
      last.close < last.open &&
      rsi >= 35 &&
      rsi <= 55 &&
      macdHist <= macdHistPrev;

    if (!buySwing && !sellSwing) return null;

    const isBuy = buySwing;
    const regime = detectMarketRegime(closed, {
      thresholds: options?.regimeThresholds,
      indexTrendRegime: options?.indexTrendRegime,
      tradeDirection: isBuy ? SetupDirection.BUY : SetupDirection.SELL,
    });
    if (regime?.trendRegime === 'SIDEWAYS') return null;

    const mtf = options?.mtfCandles
      ? evaluateMultiTimeframeConfirmation(options.mtfCandles, {
          strategyKind: 'SWING',
          config: options.mtfConfig,
          tradeDirection: isBuy ? SetupDirection.BUY : SetupDirection.SELL,
          signalTimestamp: options.signalTimestamp ?? last.openTime,
        })
      : undefined;

    const trendScore = Math.min(30, Math.round(18 + Math.min(12, (Math.abs(ema20 - ema50) / atr) * 4)));
    const pullbackScore = Math.max(12, Math.round(28 - distAtr * 10));
    const momentumScore = (isBuy ? macdHist > 0 : macdHist < 0) ? 24 : 16;
    const volScore = relVol >= 1.2 ? 18 : relVol >= 0.9 ? 13 : 8;
    const score = Math.max(
      0,
      Math.min(100, trendScore + pullbackScore + momentumScore + volScore + (regime?.confidenceDelta ?? 0) + (mtf?.confidenceDelta ?? 0)),
    );
    if (score < 70) return null;

    const isIndex = /^(NIFTY|BANKNIFTY|FINNIFTY|SENSEX|MIDCP50|\^NSE)/i.test(symbol.trim());
    const rawRiskDist = Math.max(1.5 * atr, price * 0.01);
    const riskDist = isIndex ? Math.min(rawRiskDist, price * 0.01) : Math.min(rawRiskDist, price * 0.03);
    const strikeStep = price < 300 ? 5 : price < 1000 ? 10 : price < 3000 ? 20 : price < 6000 ? 50 : 100;
    const optionType = isBuy ? OptionType.CE : OptionType.PE;
    const expectedMovePct = ((1.5 * riskDist) / Math.max(1, price)) * 100;
    const strike =
      expectedMovePct >= 2.5 || score >= 85
        ? isBuy
          ? Math.ceil(price / strikeStep) * strikeStep
          : Math.floor(price / strikeStep) * strikeStep
        : Math.round(price / strikeStep) * strikeStep;
    const intrinsic = Math.max(0, isBuy ? price - strike : strike - price);
    const indicativePremium = round2(intrinsic + atr * 1.25);
    const expiryDate = new Date(Date.now() + 30 * 24 * 60 * 60_000).toISOString().slice(0, 10);
    const optionLeg = {
      symbol: `${symbol} ${strike} ${optionType}`,
      optionType,
      strike,
      expiry: expiryDate,
      side: SetupDirection.BUY,
      indicativePremium,
      lotSize: 1,
    };

    if (isBuy) {
      const entryAtr = Math.min(atr, riskDist);
      const entryZone = { min: round2(price - 0.35 * entryAtr), max: round2(price + 0.2 * entryAtr) };
      const stopLoss = round2(entryZone.min - riskDist);
      const worstEntry = entryZone.max;
      const r = Math.max(0.01, worstEntry - stopLoss);
      const [m1, m2, m3] = isIndex ? [1.0, 1.6, 2.2] : [1.2, 2.0, 2.8];
      const targets = [round2(worstEntry + m1 * r), round2(worstEntry + m2 * r), round2(worstEntry + m3 * r)];
      const actualRR = round2((targets[1] - worstEntry) / r);
      const invalidation = `Daily close below ₹${stopLoss} invalidates swing setup`;
      const explanation = buildSignalExplanation({
        direction: SetupDirection.BUY,
        overallConfidenceScore: score,
        closedBars: closed,
        price,
        ema20,
        ema50,
        supertrendDir: supertrend?.direction ?? null,
        rsi,
        macdHist,
        atr,
        relVol,
        scoreComponents: { trend: trendScore, pullback: pullbackScore, momentum: momentumScore, volume: volScore },
        regime,
        mtf,
        entryPrice: price,
        stopLoss,
        targets,
        riskRewardRatio: actualRR,
        invalidationConditions: [invalidation],
      });
      return {
        symbol,
        direction: SetupDirection.BUY,
        strategyType: 'Swing EMA20 Pullback & Reversal (3–15 Days)',
        score,
        scoreComponents: { trend: trendScore, pullback: pullbackScore, momentum: momentumScore, volume: volScore },
        entryZone,
        stopLoss,
        targets,
        riskReward: actualRR,
        rationale: [
          ...(regime ? [regime.reason] : []),
          ...(mtf ? [mtf.summary, ...mtf.explanations.map((e) => e.reason)] : []),
          `Estimated Option Reference: ${symbol} ${strike} CE (model-derived estimate, not live chain quote)`,
          `EMA20 Pullback: Price (₹${round2(price)}) bouncing near EMA20 (₹${round2(ema20)}) above EMA50 (₹${round2(ema50)})`,
          `Confirmation: Bullish candle + Supertrend UP + RSI(14) ${round2(rsi)} + MACD Hist ${macdHist >= 0 ? '+' : ''}${round2(macdHist)}`,
          `Swing Risk: 2.0×ATR(14) stop at ₹${stopLoss} · T2 R:R = ${actualRR}:1`,
        ],
        invalidationCondition: invalidation,
        mtfConfirmation: mtf,
        explanation,
        legs: [optionLeg],
      };
    }

    const entryAtr = Math.min(atr, riskDist);
    const entryZone = { min: round2(price - 0.2 * entryAtr), max: round2(price + 0.35 * entryAtr) };
    const stopLoss = round2(entryZone.max + riskDist);
    const worstEntry = entryZone.min;
    const r = Math.max(0.01, stopLoss - worstEntry);
    const [m1, m2, m3] = isIndex ? [1.0, 1.6, 2.2] : [1.2, 2.0, 2.8];
    const targets = [round2(worstEntry - m1 * r), round2(worstEntry - m2 * r), round2(worstEntry - m3 * r)];
    const actualRR = round2((worstEntry - targets[1]) / r);
    const invalidation = `Daily close above ₹${stopLoss} invalidates swing setup`;
    const explanation = buildSignalExplanation({
      direction: SetupDirection.SELL,
      overallConfidenceScore: score,
      closedBars: closed,
      price,
      ema20,
      ema50,
      supertrendDir: supertrend?.direction ?? null,
      rsi,
      macdHist,
      atr,
      relVol,
      scoreComponents: { trend: trendScore, pullback: pullbackScore, momentum: momentumScore, volume: volScore },
      regime,
      mtf,
      entryPrice: price,
      stopLoss,
      targets,
      riskRewardRatio: actualRR,
      invalidationConditions: [invalidation],
    });
    return {
      symbol,
      direction: SetupDirection.SELL,
      strategyType: 'Swing EMA20 Rejection & Continuation (3–15 Days)',
      score,
      scoreComponents: { trend: trendScore, pullback: pullbackScore, momentum: momentumScore, volume: volScore },
      entryZone,
      stopLoss,
      targets,
      riskReward: actualRR,
      rationale: [
        ...(regime ? [regime.reason] : []),
        ...(mtf ? [mtf.summary, ...mtf.explanations.map((e) => e.reason)] : []),
        `Estimated Option Reference: ${symbol} ${strike} PE (model-derived estimate, not live chain quote)`,
        `EMA20 Rejection: Price (₹${round2(price)}) rejecting near EMA20 (₹${round2(ema20)}) below EMA50 (₹${round2(ema50)})`,
        `Confirmation: Bearish candle + Supertrend DOWN + RSI(14) ${round2(rsi)} + MACD Hist ${macdHist >= 0 ? '+' : ''}${round2(macdHist)}`,
        `Swing Risk: 2.0×ATR(14) stop at ₹${stopLoss} · T2 R:R = ${actualRR}:1`,
      ],
      invalidationCondition: invalidation,
      mtfConfirmation: mtf,
      explanation,
      legs: [optionLeg],
    };
  }

  /**
   * Distinct Multi-Week Positional Strategy (2–6 Weeks hold):
   * Requires EMA50/100 macro alignment + EMA20/50 alignment + Supertrend + 2.5x ATR stop & 3.0:1 R:R.
   */
  evaluatePositionalSetup(
    rawBars: OhlcvBar[],
    symbol: string,
    options?: {
      indexTrendRegime?: TrendRegime;
      regimeThresholds?: Partial<RegimeThresholds>;
      mtfCandles?: Partial<Record<MtfTimeframe, OhlcvBar[]>>;
      mtfConfig?: Partial<MtfStrategyConfig>;
      signalTimestamp?: string | Date;
    },
  ) {
    const closed = this.sanitizeBars(rawBars);
    if (closed.length < 102) return null;

    const closes = closed.map((b) => b.close);
    const last = closed[closed.length - 1];
    const ema20 = computeEma(closes, 20);
    const ema50 = computeEma(closes, 50);
    const ema100 = computeEma(closes, 100);
    const atr = computeAtr(closed, 14);
    const relVol = computeRelativeVolume(closed.map((b) => b.volume), 20);
    const rsiSeries = computeRsi(closes, 14);
    const rsiRaw = rsiSeries[rsiSeries.length - 1];
    const rsi = typeof rsiRaw === 'number' && Number.isFinite(rsiRaw) ? rsiRaw : null;
    const stSeries = computeSupertrend(closed, 10, 3);
    const supertrend = stSeries[stSeries.length - 1] ?? null;
    if (ema20 === null || ema50 === null || ema100 === null || atr === null || atr <= 0 || rsi === null || relVol === null) {
      return null;
    }

    const price = last.close;
    const distAtr = Math.abs(price - ema50) / atr;
    const buyPos =
      ema20 > ema50 &&
      ema50 > ema100 &&
      supertrend?.direction === 1 &&
      price > ema20 &&
      distAtr <= 3.0 &&
      rsi >= 50 &&
      rsi <= 68 &&
      relVol >= 0.9;

    const sellPos =
      ema20 < ema50 &&
      ema50 < ema100 &&
      supertrend?.direction === -1 &&
      price < ema20 &&
      distAtr <= 3.0 &&
      rsi <= 50 &&
      rsi >= 32 &&
      relVol >= 0.9;

    if (!buyPos && !sellPos) return null;

    const isBuy = buyPos;
    const regime = detectMarketRegime(closed, {
      thresholds: options?.regimeThresholds,
      indexTrendRegime: options?.indexTrendRegime,
      tradeDirection: isBuy ? SetupDirection.BUY : SetupDirection.SELL,
    });
    if (regime?.trendRegime === 'SIDEWAYS') return null;

    const mtf = options?.mtfCandles
      ? evaluateMultiTimeframeConfirmation(options.mtfCandles, {
          strategyKind: 'POSITIONAL',
          config: options.mtfConfig,
          tradeDirection: isBuy ? SetupDirection.BUY : SetupDirection.SELL,
          signalTimestamp: options.signalTimestamp ?? last.openTime,
        })
      : undefined;

    const trendComp = Math.min(35, Math.round(22 + Math.min(13, (Math.abs(ema50 - ema100) / atr) * 3)));
    const structComp = Math.max(12, Math.round(25 - distAtr * 4));
    const momComp = Math.round(14 + (1 - Math.min(1, Math.abs(rsi - 50) / 20)) * 8);
    const volComp = Math.min(18, Math.round(10 + Math.min(8, (relVol - 0.9) * 8)));
    const score = Math.max(
      0,
      Math.min(100, trendComp + structComp + momComp + volComp + (regime?.confidenceDelta ?? 0) + (mtf?.confidenceDelta ?? 0)),
    );
    if (score < 76) return null;

    const riskDist = Math.max(2.5 * atr, price * 0.02);
    const entryZone = { min: round2(price - 0.4 * atr), max: round2(price + 0.4 * atr) };
    const stopLoss = round2(isBuy ? entryZone.min - riskDist : entryZone.max + riskDist);
    const worstEntry = isBuy ? entryZone.max : entryZone.min;
    const r = Math.max(0.01, Math.abs(worstEntry - stopLoss));
    const targets = isBuy
      ? [round2(worstEntry + 2.0 * r), round2(worstEntry + 3.0 * r), round2(worstEntry + 4.0 * r)]
      : [round2(worstEntry - 2.0 * r), round2(worstEntry - 3.0 * r), round2(worstEntry - 4.0 * r)];
    const actualRR = round2(Math.abs(targets[1] - worstEntry) / r);

    return {
      symbol,
      direction: isBuy ? SetupDirection.BUY : SetupDirection.SELL,
      strategyType: 'Macro Positional Trend (EMA20/50/100 + Supertrend · 2–6 Weeks)',
      score,
      scoreComponents: { trend: trendComp, structure: structComp, momentum: momComp, volume: volComp },
      entryZone,
      stopLoss,
      targets,
      riskReward: actualRR,
      rationale: [
        ...(regime ? [regime.reason] : []),
        ...(mtf ? [mtf.summary, ...mtf.explanations.map((e) => e.reason)] : []),
        `Macro Alignment: EMA20 (₹${round2(ema20)}) ${isBuy ? '>' : '<'} EMA50 (₹${round2(ema50)}) ${isBuy ? '>' : '<'} EMA100 (₹${round2(ema100)})`,
        `Positional Risk: 2.5×ATR(14) stop at ₹${stopLoss} · T2 R:R = ${actualRR}:1 · RSI(14) = ${round2(rsi)}`,
      ],
      invalidationCondition: `Weekly/daily close ${isBuy ? 'below' : 'above'} ₹${stopLoss} invalidates positional thesis`,
      mtfConfirmation: mtf,
      legs: [],
    };
  }

  /**
   * Evaluates a symbol and always returns a complete SignalExplanation — including HOLD / rejection reasons.
   */
  evaluateWithExplanation(
    rawBars: OhlcvBar[],
    symbol: string,
    options?: {
      indexTrendRegime?: TrendRegime;
      regimeThresholds?: Partial<RegimeThresholds>;
      mtfCandles?: Partial<Record<MtfTimeframe, OhlcvBar[]>>;
      mtfConfig?: Partial<MtfStrategyConfig>;
      signalTimestamp?: string | Date;
      riskBudget?: { capital: number; riskPerTradePercent: number };
    },
  ): SignalExplanation {
    const signal = this.evaluateDirectionalSetup(rawBars, symbol, undefined, options);
    if (signal) return signal.explanation;

    const closed = this.sanitizeBars(rawBars);
    const closes = closed.map((b) => b.close);
    const price = closes.length > 0 ? closes[closes.length - 1] : 0;
    const ema20 = computeEma(closes, 20);
    const ema50 = computeEma(closes, 50);
    const atr = computeAtr(closed, 14);
    const relVol = computeRelativeVolume(closed.map((b) => b.volume), 20);
    const regime = detectMarketRegime(closed, {
      thresholds: options?.regimeThresholds,
      indexTrendRegime: options?.indexTrendRegime,
    });
    const mtf = options?.mtfCandles
      ? evaluateMultiTimeframeConfirmation(options.mtfCandles, {
          strategyKind: 'DIRECTIONAL',
          config: options.mtfConfig,
          signalTimestamp: options.signalTimestamp,
        })
      : undefined;

    const reasons: string[] = [];
    if (closed.length < 52) reasons.push(`Insufficient closed bars (${closed.length} < 52 required)`);
    if (regime?.trendRegime === 'SIDEWAYS') reasons.push('Market regime is SIDEWAYS (unsuitable for directional entry)');
    if (ema20 !== null && ema50 !== null && ema20 === ema50) reasons.push('EMA20 equals EMA50 (no trend separation)');
    if (relVol !== null && relVol < 0.85) reasons.push(`Relative volume ${round2(relVol)}x is below 0.85x minimum`);
    if (reasons.length === 0) reasons.push('Directional confluence gates (EMA/VWAP/Supertrend/RSI/MACD) not aligned');

    return buildSignalExplanation({
      direction: 'HOLD',
      overallConfidenceScore: 0,
      closedBars: closed,
      price,
      ema20,
      ema50,
      atr,
      relVol,
      regime,
      mtf,
      rejectionReason: reasons.join('; '),
      riskBudget: options?.riskBudget,
    });
  }
}
