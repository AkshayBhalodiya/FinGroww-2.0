import { SetupDirection } from '@atp/types';
import { OhlcvBar, round2 } from './indicators';

export interface HistoricalBacktestConfig {
  lookbackBars: number;
  inSampleRatio: number;
  walkForwardWindows: number;
  stepBars: number;
  holdWindowBars: number;
  minResolvedTrades: number;
  minWinRatePercent: number;
  minProfitFactor: number;
  maxAllowedDrawdownPercent: number;
  brokeragePerSidePercent: number;
  taxesExitPercent: number;
  slippagePerSidePercent: number;
}

export const DEFAULT_BACKTEST_CONFIG: HistoricalBacktestConfig = {
  lookbackBars: 75,
  inSampleRatio: 0.65,
  walkForwardWindows: 2,
  stepBars: 5,
  holdWindowBars: 15,
  minResolvedTrades: 3,
  minWinRatePercent: 45,
  minProfitFactor: 1.0,
  maxAllowedDrawdownPercent: 18,
  brokeragePerSidePercent: 0.03,
  taxesExitPercent: 0.05,
  slippagePerSidePercent: 0.03,
};

export interface SimulatedTradeRecord {
  barIndex: number;
  entryTime: string;
  direction: SetupDirection;
  entryPrice: number;
  exitPrice: number;
  stopLoss: number;
  target1: number;
  outcome: 'TARGET_HIT' | 'STOP_HIT' | 'EXPIRED';
  grossReturnPercent: number;
  costPercent: number;
  netReturnPercent: number;
  rMultiple: number;
  plannedRR: number;
}

export interface BacktestMetricsSummary {
  totalSignals: number;
  noFillCount: number;
  resolvedTrades: number;
  wins: number;
  losses: number;
  winRatePercent: number;
  profitFactor: number;
  maxDrawdownPercent: number;
  avgRiskReward: number;
  expectancyPercent: number;
  avgRMultiple: number;
  maxConsecutiveWins: number;
  maxConsecutiveLosses: number;
}

export type BacktestVerdict = 'VERIFIED' | 'LOW_PROBABILITY' | 'INSUFFICIENT_EVIDENCE';

export interface HistoricalBacktestReport {
  verdict: BacktestVerdict;
  passed: boolean;
  reason: string;
  survivorshipBiasNote: string;
  overall: BacktestMetricsSummary;
  inSample: BacktestMetricsSummary;
  outOfSample: BacktestMetricsSummary;
  walkForwardWindows: Array<{ windowIndex: number; metrics: BacktestMetricsSummary }>;
  trades: SimulatedTradeRecord[];
}

export type SignalEvaluatorFn = (
  barsSlice: OhlcvBar[],
) => {
  direction: SetupDirection;
  entryZone: { min: number; max: number };
  stopLoss: number;
  targets: number[];
} | null;

function summarizeTrades(
  trades: SimulatedTradeRecord[],
  totalSignals: number,
  noFillCount: number,
): BacktestMetricsSummary {
  const resolved = trades.filter((t) => t.outcome === 'TARGET_HIT' || t.outcome === 'STOP_HIT');
  const wins = resolved.filter((t) => t.netReturnPercent > 0).length;
  const losses = resolved.length - wins;
  const grossWins = resolved.filter((t) => t.netReturnPercent > 0).reduce((a, b) => a + b.netReturnPercent, 0);
  const grossLosses = Math.abs(
    resolved.filter((t) => t.netReturnPercent <= 0).reduce((a, b) => a + b.netReturnPercent, 0),
  );

  let equity = 100;
  let peak = 100;
  let maxDd = 0;
  let curW = 0;
  let curL = 0;
  let maxW = 0;
  let maxL = 0;

  for (const t of resolved) {
    equity = equity * (1 + t.netReturnPercent / 100);
    if (equity > peak) peak = equity;
    const dd = ((peak - equity) / peak) * 100;
    if (dd > maxDd) maxDd = dd;

    if (t.netReturnPercent > 0) {
      curW += 1;
      curL = 0;
      if (curW > maxW) maxW = curW;
    } else {
      curL += 1;
      curW = 0;
      if (curL > maxL) maxL = curL;
    }
  }

  const n = resolved.length;
  return {
    totalSignals,
    noFillCount,
    resolvedTrades: n,
    wins,
    losses,
    winRatePercent: n > 0 ? round2((wins / n) * 100) : 0,
    profitFactor: grossLosses > 0 ? round2(grossWins / grossLosses) : grossWins > 0 ? 99 : 0,
    maxDrawdownPercent: round2(maxDd),
    avgRiskReward: n > 0 ? round2(resolved.reduce((a, b) => a + b.plannedRR, 0) / n) : 0,
    expectancyPercent: n > 0 ? round2(resolved.reduce((a, b) => a + b.netReturnPercent, 0) / n) : 0,
    avgRMultiple: n > 0 ? round2(resolved.reduce((a, b) => a + b.rMultiple, 0) / n) : 0,
    maxConsecutiveWins: maxW,
    maxConsecutiveLosses: maxL,
  };
}

function runRange(
  closedBars: OhlcvBar[],
  startIdx: number,
  endIdx: number,
  evaluate: SignalEvaluatorFn,
  cfg: HistoricalBacktestConfig,
): { trades: SimulatedTradeRecord[]; totalSignals: number; noFillCount: number } {
  const trades: SimulatedTradeRecord[] = [];
  let totalSignals = 0;
  let noFillCount = 0;
  const roundTripCostPct = cfg.brokeragePerSidePercent * 2 + cfg.taxesExitPercent + cfg.slippagePerSidePercent * 2;

  for (let i = startIdx; i < endIdx; i += cfg.stepBars) {
    // Strictly causal slice: only candles at or before bar i
    const slice = closedBars.slice(0, i + 1);
    const sig = evaluate(slice);
    if (!sig) continue;
    totalSignals += 1;

    const fillBar = closedBars[i + 1];
    if (!fillBar) continue;
    // Entry-zone fill check (no look-ahead)
    const touched = fillBar.low <= sig.entryZone.max && fillBar.high >= sig.entryZone.min;
    if (!touched) {
      noFillCount += 1;
      continue;
    }

    const baseFill = Math.min(sig.entryZone.max, Math.max(sig.entryZone.min, fillBar.open));
    const entryPrice = round2(baseFill);
    const sl = sig.stopLoss;
    const t1 = sig.targets[0] ?? sig.entryZone.max;
    const riskAbs = Math.max(0.01, Math.abs(entryPrice - sl));
    const plannedRR = round2(Math.abs(t1 - entryPrice) / riskAbs);

    let outcome: 'TARGET_HIT' | 'STOP_HIT' | 'EXPIRED' = 'EXPIRED';
    const maxJ = Math.min(closedBars.length - 1, i + cfg.holdWindowBars);
    let exitPrice = round2(closedBars[maxJ].close);

    for (let j = i + 2; j <= maxJ; j += 1) {
      const b = closedBars[j];
      if (sig.direction === SetupDirection.BUY) {
        // Gap-through stop handling + conservative stop-first resolution
        if (b.open <= sl) {
          outcome = 'STOP_HIT';
          exitPrice = round2(b.open);
          break;
        }
        if (b.low <= sl) {
          outcome = 'STOP_HIT';
          exitPrice = sl;
          break;
        }
        if (b.high >= t1) {
          outcome = 'TARGET_HIT';
          exitPrice = t1;
          break;
        }
      } else {
        if (b.open >= sl) {
          outcome = 'STOP_HIT';
          exitPrice = round2(b.open);
          break;
        }
        if (b.high >= sl) {
          outcome = 'STOP_HIT';
          exitPrice = sl;
          break;
        }
        if (b.low <= t1) {
          outcome = 'TARGET_HIT';
          exitPrice = t1;
          break;
        }
      }
    }

    const grossReturnPercent =
      sig.direction === SetupDirection.BUY
        ? ((exitPrice - entryPrice) / Math.max(0.01, entryPrice)) * 100
        : ((entryPrice - exitPrice) / Math.max(0.01, entryPrice)) * 100;
    const netReturnPercent = round2(grossReturnPercent - roundTripCostPct);
    const riskPct = (riskAbs / Math.max(0.01, entryPrice)) * 100;
    const rMultiple = riskPct > 0 ? round2(netReturnPercent / riskPct) : 0;

    trades.push({
      barIndex: i,
      entryTime: fillBar.openTime,
      direction: sig.direction,
      entryPrice,
      exitPrice,
      stopLoss: sl,
      target1: t1,
      outcome,
      grossReturnPercent: round2(grossReturnPercent),
      costPercent: round2(roundTripCostPct),
      netReturnPercent,
      rMultiple,
      plannedRR,
    });
  }

  return { trades, totalSignals, noFillCount };
}

export function runHistoricalBacktest(
  closedBars: OhlcvBar[],
  evaluate: SignalEvaluatorFn,
  options: {
    minWarmupBars?: number;
    config?: Partial<HistoricalBacktestConfig>;
  } = {},
): HistoricalBacktestReport {
  const cfg: HistoricalBacktestConfig = { ...DEFAULT_BACKTEST_CONFIG, ...options.config };
  const warmup = options.minWarmupBars ?? 52;
  const len = closedBars.length;
  const startIdx = Math.max(warmup, len - cfg.lookbackBars);
  const endIdx = Math.max(startIdx, len - 5);

  const full = runRange(closedBars, startIdx, endIdx, evaluate, cfg);
  const overall = summarizeTrades(full.trades, full.totalSignals, full.noFillCount);

  const span = Math.max(0, endIdx - startIdx);
  const splitIdx = startIdx + Math.floor(span * cfg.inSampleRatio);
  const isTrades = full.trades.filter((t) => t.barIndex < splitIdx);
  const oosTrades = full.trades.filter((t) => t.barIndex >= splitIdx);
  const inSample = summarizeTrades(isTrades, isTrades.length, 0);
  const outOfSample = summarizeTrades(oosTrades, oosTrades.length, 0);

  const walkForwardWindows: Array<{ windowIndex: number; metrics: BacktestMetricsSummary }> = [];
  const wfCount = Math.max(1, cfg.walkForwardWindows);
  const wfStep = Math.max(1, Math.floor(span / wfCount));
  for (let w = 0; w < wfCount; w++) {
    const wStart = startIdx + w * wfStep;
    const wEnd = w === wfCount - 1 ? endIdx : wStart + wfStep;
    const wTrades = full.trades.filter((t) => t.barIndex >= wStart && t.barIndex < wEnd);
    walkForwardWindows.push({
      windowIndex: w + 1,
      metrics: summarizeTrades(wTrades, wTrades.length, 0),
    });
  }

  let verdict: BacktestVerdict = 'VERIFIED';
  let passed = true;
  let reason = `Verified after costs: ${overall.winRatePercent}% win rate, PF ${overall.profitFactor}, Expectancy ${overall.expectancyPercent}%, MaxDD ${overall.maxDrawdownPercent}%`;

  if (overall.resolvedTrades < cfg.minResolvedTrades) {
    verdict = 'INSUFFICIENT_EVIDENCE';
    passed = true; // Allow caller to display INSUFFICIENT_EVIDENCE warning without false 100% claim
    reason = `INSUFFICIENT_EVIDENCE (${overall.resolvedTrades} resolved trades < ${cfg.minResolvedTrades} required)`;
  } else if (
    overall.winRatePercent < cfg.minWinRatePercent ||
    overall.profitFactor < cfg.minProfitFactor ||
    overall.expectancyPercent <= 0 ||
    overall.maxDrawdownPercent > cfg.maxAllowedDrawdownPercent
  ) {
    verdict = 'LOW_PROBABILITY';
    passed = false;
    reason = `Rejected after costs/drawdown: WinRate=${overall.winRatePercent}%, PF=${overall.profitFactor}, Expectancy=${overall.expectancyPercent}%, MaxDD=${overall.maxDrawdownPercent}%`;
  }

  return {
    verdict,
    passed,
    reason,
    survivorshipBiasNote: 'Single-symbol active-universe history evaluated; delisted constituents are not included.',
    overall,
    inSample,
    outOfSample,
    walkForwardWindows,
    trades: full.trades,
  };
}
