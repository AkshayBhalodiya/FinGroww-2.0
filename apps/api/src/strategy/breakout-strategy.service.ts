import { Injectable, Optional } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { DataFreshness, SetupDirection } from '@atp/types';
import { SignalEvaluation, SignalEvaluationDocument } from '../database/schemas/signal-evaluation.schema';
import {
  computeAtr,
  computeEma,
  computeRelativeVolume,
  computeVwap,
  OhlcvBar,
  round2,
} from './indicators';
import { computeRsi, computeSupertrend } from './indicators-extended';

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
    if (ema20 === null || ema20Prev === null || ema50 === null || atr === null || atr <= 0) return null;

    const price = last.close;
    const prior10High = Math.max(...closed.slice(-11, -1).map((b) => b.high));
    const prior10Low = Math.min(...closed.slice(-11, -1).map((b) => b.low));

    let buyTrend = 0;
    if (ema20 > ema50) buyTrend += 15;
    if (ema20 > ema20Prev) buyTrend += 8;
    if (supertrend?.direction === 1) buyTrend += 7;

    let buyMomentum = 0;
    if (rsi !== null && rsi >= 50 && rsi <= 74) buyMomentum += 18;
    else if (rsi !== null && rsi > 45 && rsi < 50) buyMomentum += 10;
    if (price > ema20) buyMomentum += 7;

    const buyVol = relVol !== null ? (relVol >= 1.5 ? 25 : relVol >= 1.15 ? 18 : relVol >= 0.9 ? 10 : 5) : 10;
    let buyStruct = 0;
    if (price >= prior10High * 0.992) buyStruct += 12;
    if (last.close > last.open) buyStruct += 8;
    const buyScore = buyTrend + buyMomentum + buyVol + buyStruct;

    let sellTrend = 0;
    if (ema20 < ema50) sellTrend += 15;
    if (ema20 < ema20Prev) sellTrend += 8;
    if (supertrend?.direction === -1) sellTrend += 7;

    let sellMomentum = 0;
    if (rsi !== null && rsi <= 50 && rsi >= 26) sellMomentum += 18;
    else if (rsi !== null && rsi > 50 && rsi < 55) sellMomentum += 10;
    if (price < ema20) sellMomentum += 7;

    const sellVol = relVol !== null ? (relVol >= 1.5 ? 25 : relVol >= 1.15 ? 18 : relVol >= 0.9 ? 10 : 5) : 10;
    let sellStruct = 0;
    if (price <= prior10Low * 1.008) sellStruct += 12;
    if (last.close < last.open) sellStruct += 8;
    const sellScore = sellTrend + sellMomentum + sellVol + sellStruct;

    const isBuy = buyScore >= sellScore;
    const score = isBuy ? buyScore : sellScore;
    if (score < 62) return null;

    const stLabel = supertrend?.direction === 1 ? 'BULLISH' : supertrend?.direction === -1 ? 'BEARISH' : 'NEUTRAL';
    const riskDist = Math.max(1.5 * atr, price * 0.005);
    if (isBuy) {
      const stopLoss = round2(price - riskDist);
      const r = price - stopLoss;
      const targets = [round2(price + 1.5 * r), round2(price + 2.2 * r), round2(price + 3.0 * r)];
      return {
        symbol,
        direction: SetupDirection.BUY,
        strategyType: 'EMA20/50 + Supertrend + RSI Momentum (Bullish)',
        score,
        scoreComponents: { trend: buyTrend, momentum: buyMomentum, volume: buyVol, structure: buyStruct },
        entryZone: { min: round2(price - 0.25 * atr), max: round2(price + 0.15 * atr) },
        stopLoss,
        targets,
        riskReward: 2.2,
        rationale: [
          `EMA20 (${round2(ema20)}) ${ema20 > ema50 ? 'above' : 'near'} EMA50 (${round2(ema50)}) with ${stLabel} Supertrend`,
          `RSI(14) at ${rsi !== null ? round2(rsi) : 'N/A'}; ATR(14) = ₹${round2(atr)}`,
          `Relative volume ${relVol !== null ? `${round2(relVol)}x` : 'N/A'} vs 20-day average`,
        ],
        invalidationCondition: `Daily close below ₹${stopLoss} invalidates bullish setup`,
      };
    }

    const stopLoss = round2(price + riskDist);
    const r = stopLoss - price;
    const targets = [round2(price - 1.5 * r), round2(price - 2.2 * r), round2(price - 3.0 * r)];
    return {
      symbol,
      direction: SetupDirection.SELL,
      strategyType: 'EMA20/50 + Supertrend + RSI Breakdown (Bearish)',
      score,
      scoreComponents: { trend: sellTrend, momentum: sellMomentum, volume: sellVol, structure: sellStruct },
      entryZone: { min: round2(price - 0.15 * atr), max: round2(price + 0.25 * atr) },
      stopLoss,
      targets,
      riskReward: 2.2,
      rationale: [
        `EMA20 (${round2(ema20)}) ${ema20 < ema50 ? 'below' : 'near'} EMA50 (${round2(ema50)}) with ${stLabel} Supertrend`,
        `RSI(14) at ${rsi !== null ? round2(rsi) : 'N/A'}; ATR(14) = ₹${round2(atr)}`,
        `Relative volume ${relVol !== null ? `${round2(relVol)}x` : 'N/A'} vs 20-day average`,
      ],
      invalidationCondition: `Daily close above ₹${stopLoss} invalidates bearish setup`,
    };
  }
}
