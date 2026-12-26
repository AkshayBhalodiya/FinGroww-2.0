import { Injectable, Optional } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { DataFreshness } from '@atp/types';
import { SignalEvaluation, SignalEvaluationDocument } from '../database/schemas/signal-evaluation.schema';
import {
  computeAtr,
  computeEma,
  computeRelativeVolume,
  computeVwap,
  OhlcvBar,
  round2,
} from './indicators';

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
}
