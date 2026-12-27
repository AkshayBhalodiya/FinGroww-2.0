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
import { computeMacd, computeRsi, computeSupertrend } from './indicators-extended';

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

  evaluateDirectionalSetup(rawBars: OhlcvBar[], symbol: string): {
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
    const closed = rawBars.filter((b) => b.isClosed !== false);
    if (closed.length < 52) return null;

    const closes = closed.map((b) => b.close);
    const last = closed[closed.length - 1];
    const ema20 = computeEma(closes, 20);
    const ema20Prev = computeEma(closes.slice(0, -1), 20);
    const ema50 = computeEma(closes, 50);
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
    if (ema20 === null || ema20Prev === null || ema50 === null || atr === null || atr <= 0) return null;

    const price = last.close;
    const prior10High = Math.max(...closed.slice(-11, -1).map((b) => b.high));
    const prior10Low = Math.min(...closed.slice(-11, -1).map((b) => b.low));

    // Strict Trend + Momentum + Volume Gates to filter out low-probability setups
    const buyEligible =
      ema20 > ema50 &&
      ema20 > ema20Prev &&
      price > ema20 &&
      supertrend?.direction === 1 &&
      macdHist > 0 &&
      rsi !== null &&
      rsi >= 52 &&
      rsi <= 68 &&
      relVol !== null &&
      relVol >= 1.1;

    const sellEligible =
      ema20 < ema50 &&
      ema20 < ema20Prev &&
      price < ema20 &&
      supertrend?.direction === -1 &&
      macdHist < 0 &&
      rsi !== null &&
      rsi <= 48 &&
      rsi >= 32 &&
      relVol !== null &&
      relVol >= 1.1;

    if (!buyEligible && !sellEligible) return null;

    const isBuy = buyEligible;
    const trendScore = 30;
    const momentumScore = (isBuy ? macdHist > macdHistPrev : macdHist < macdHistPrev) ? 25 : 20;
    const volScore = relVol! >= 1.6 ? 25 : relVol! >= 1.3 ? 21 : 17;
    const structScore = isBuy
      ? (price >= prior10High * 0.995 ? 12 : 7) + (last.close > last.open ? 8 : 3)
      : (price <= prior10Low * 1.005 ? 12 : 7) + (last.close < last.open ? 8 : 3);

    const score = trendScore + momentumScore + volScore + structScore;
    if (score < 75) return null;

    const stLabel = supertrend?.direction === 1 ? 'BULLISH' : 'BEARISH';
    const riskDist = Math.max(1.5 * atr, price * 0.005);
    const strikeStep = price < 300 ? 5 : price < 1000 ? 10 : price < 3000 ? 20 : price < 6000 ? 50 : 100;
    const optionType = isBuy ? OptionType.CE : OptionType.PE;
    // Slight ITM / ATM strike (~0.55-0.60 delta) for optimal risk-adjusted option profit
    const strike = isBuy
      ? Math.floor(price / strikeStep) * strikeStep
      : Math.ceil(price / strikeStep) * strikeStep;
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

    if (isBuy) {
      const stopLoss = round2(price - riskDist);
      const r = price - stopLoss;
      const targets = [round2(price + 1.5 * r), round2(price + 2.2 * r), round2(price + 3.0 * r)];
      return {
        symbol,
        direction: SetupDirection.BUY,
        strategyType: 'High-Conviction Confluence (EMA20/50 + Supertrend + MACD + RSI)',
        score,
        scoreComponents: { trend: trendScore, momentum: momentumScore, volume: volScore, structure: structScore },
        entryZone: { min: round2(price - 0.25 * atr), max: round2(price + 0.15 * atr) },
        stopLoss,
        targets,
        riskReward: 2.2,
        rationale: [
          `Option Play: BUY ${symbol} ${strike} CE (ATM/near-ITM ~0.55 delta captures max upside with capped option risk)`,
          `Trend Aligned: EMA20 (₹${round2(ema20)}) > EMA50 (₹${round2(ema50)}) with ${stLabel} Supertrend (10,3)`,
          `Momentum: MACD Histogram +${round2(macdHist)} & RSI(14) = ${round2(rsi!)} (healthy 52–68 zone, not overbought)`,
          `Volume & Risk: ${round2(relVol!)}x relative volume vs 20-day avg • ATR(14) = ₹${round2(atr)} • 2.2:1 R:R`,
        ],
        invalidationCondition: `Daily close below ₹${stopLoss} invalidates bullish setup`,
        legs: [optionLeg],
      };
    }

    const stopLoss = round2(price + riskDist);
    const r = stopLoss - price;
    const targets = [round2(price - 1.5 * r), round2(price - 2.2 * r), round2(price - 3.0 * r)];
    return {
      symbol,
      direction: SetupDirection.SELL,
      strategyType: 'High-Conviction Confluence (EMA20/50 + Supertrend + MACD + RSI)',
      score,
      scoreComponents: { trend: trendScore, momentum: momentumScore, volume: volScore, structure: structScore },
      entryZone: { min: round2(price - 0.15 * atr), max: round2(price + 0.25 * atr) },
      stopLoss,
      targets,
      riskReward: 2.2,
      rationale: [
        `Option Play: BUY ${symbol} ${strike} PE (ATM/near-ITM ~0.55 delta captures max downside move with capped option risk)`,
        `Trend Aligned: EMA20 (₹${round2(ema20)}) < EMA50 (₹${round2(ema50)}) with ${stLabel} Supertrend (10,3)`,
        `Momentum: MACD Histogram ${round2(macdHist)} & RSI(14) = ${round2(rsi!)} (bearish 32–48 zone, not oversold)`,
        `Volume & Risk: ${round2(relVol!)}x relative volume vs 20-day avg • ATR(14) = ₹${round2(atr)} • 2.2:1 R:R`,
      ],
      invalidationCondition: `Daily close above ₹${stopLoss} invalidates bearish setup`,
      legs: [optionLeg],
    };
  }

  /**
   * Multi-day Swing Trade evaluator (3–15 days hold):
   * Looks for healthy pullbacks to EMA20 inside an established EMA20/50 + Supertrend trend with reversal candle.
   */
  evaluateSwingSetup(rawBars: OhlcvBar[], symbol: string): {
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
    const closed = rawBars.filter((b) => b.isClosed !== false);
    if (closed.length < 52) return null;

    const closes = closed.map((b) => b.close);
    const last = closed[closed.length - 1];
    const ema20 = computeEma(closes, 20);
    const ema50 = computeEma(closes, 50);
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
    if (ema20 === null || ema50 === null || atr === null || atr <= 0 || rsi === null) return null;

    const price = last.close;
    const buySwing =
      ema20 > ema50 &&
      supertrend?.direction === 1 &&
      price >= ema20 * 0.98 &&
      price <= ema20 * 1.04 &&
      last.close > last.open &&
      rsi >= 45 &&
      rsi <= 65 &&
      macdHist >= macdHistPrev;

    const sellSwing =
      ema20 < ema50 &&
      supertrend?.direction === -1 &&
      price <= ema20 * 1.02 &&
      price >= ema20 * 0.96 &&
      last.close < last.open &&
      rsi >= 35 &&
      rsi <= 55 &&
      macdHist <= macdHistPrev;

    if (!buySwing && !sellSwing) return null;

    const isBuy = buySwing;
    const trendScore = 30;
    const distPct = Math.abs(price - ema20) / ema20;
    const pullbackScore = distPct <= 0.015 ? 28 : 22;
    const momentumScore = (isBuy ? macdHist > 0 : macdHist < 0) ? 24 : 18;
    const volScore = relVol !== null && relVol >= 1.2 ? 18 : 12;
    const score = trendScore + pullbackScore + momentumScore + volScore;
    if (score < 72) return null;

    const riskDist = Math.max(2.0 * atr, price * 0.012);
    const strikeStep = price < 300 ? 5 : price < 1000 ? 10 : price < 3000 ? 20 : price < 6000 ? 50 : 100;
    const optionType = isBuy ? OptionType.CE : OptionType.PE;
    const strike = isBuy ? Math.floor(price / strikeStep) * strikeStep : Math.ceil(price / strikeStep) * strikeStep;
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
      const stopLoss = round2(price - riskDist);
      const r = price - stopLoss;
      return {
        symbol,
        direction: SetupDirection.BUY,
        strategyType: 'Swing EMA20 Pullback & Reversal (3–15 Days)',
        score,
        scoreComponents: { trend: trendScore, pullback: pullbackScore, momentum: momentumScore, volume: volScore },
        entryZone: { min: round2(price - 0.35 * atr), max: round2(price + 0.2 * atr) },
        stopLoss,
        targets: [round2(price + 1.5 * r), round2(price + 2.5 * r), round2(price + 3.5 * r)],
        riskReward: 2.5,
        rationale: [
          `Swing Option Play: BUY ${symbol} ${strike} CE (Monthly expiry ${expiryDate} gives 30d time cushion)`,
          `EMA20 Pullback: Price (₹${round2(price)}) bouncing near EMA20 (₹${round2(ema20)}) above EMA50 (₹${round2(ema50)})`,
          `Confirmation: Bullish candle + Supertrend UP + RSI(14) ${round2(rsi)} + rising MACD Hist`,
          `Swing Risk: 2.0×ATR(14) stop at ₹${stopLoss} with 2.5:1 R:R`,
        ],
        invalidationCondition: `Daily close below ₹${stopLoss} invalidates swing setup`,
        legs: [optionLeg],
      };
    }

    const stopLoss = round2(price + riskDist);
    const r = stopLoss - price;
    return {
      symbol,
      direction: SetupDirection.SELL,
      strategyType: 'Swing EMA20 Rejection & Continuation (3–15 Days)',
      score,
      scoreComponents: { trend: trendScore, pullback: pullbackScore, momentum: momentumScore, volume: volScore },
      entryZone: { min: round2(price - 0.2 * atr), max: round2(price + 0.35 * atr) },
      stopLoss,
      targets: [round2(price - 1.5 * r), round2(price - 2.5 * r), round2(price - 3.5 * r)],
      riskReward: 2.5,
      rationale: [
        `Swing Option Play: BUY ${symbol} ${strike} PE (Monthly expiry ${expiryDate} gives 30d time cushion)`,
        `EMA20 Rejection: Price (₹${round2(price)}) rejecting near EMA20 (₹${round2(ema20)}) below EMA50 (₹${round2(ema50)})`,
        `Confirmation: Bearish candle + Supertrend DOWN + RSI(14) ${round2(rsi)} + falling MACD Hist`,
        `Swing Risk: 2.0×ATR(14) stop at ₹${stopLoss} with 2.5:1 R:R`,
      ],
      invalidationCondition: `Daily close above ₹${stopLoss} invalidates swing setup`,
      legs: [optionLeg],
    };
  }
}
