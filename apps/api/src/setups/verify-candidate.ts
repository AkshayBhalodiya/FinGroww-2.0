import { SetupDirection } from '@atp/types';
import { BreakoutStrategyService } from '../strategy/breakout-strategy.service';
import { HistoricalBacktestReport, runHistoricalBacktest, SignalEvaluatorFn } from '../strategy/historical-backtest.engine';
import { OhlcvBar } from '../strategy/indicators';

export type ScanMode = 'DIRECTIONAL' | 'SWING' | 'POSITIONAL';
export type ScanBar = OhlcvBar & { isClosed: boolean };
export type PrecomputedSetup = { direction: SetupDirection; entryZone: { min: number; max: number }; stopLoss: number; targets: number[] } | null;

export interface CandidateCheck {
  passed: boolean;
  status: 'VERIFIED' | 'LOW_PROBABILITY' | 'INSUFFICIENT_EVIDENCE';
  wins: number;
  losses: number;
  winRate: number | null;
  confirmed: boolean;
  report?: HistoricalBacktestReport;
}

/** The scanner's second check: two-bar confirmation, then the same rules replayed on the earlier bars. */
export function verifyCandidate(
  strategy: BreakoutStrategyService,
  mappedBars: ScanBar[],
  symbol: string,
  mode: ScanMode,
  precomputedEval?: PrecomputedSetup,
): CandidateCheck {
  const closedOnly = mappedBars.filter((b) => b.isClosed !== false);
  const len = closedOnly.length;
  if (len < 60) {
    return { passed: false, status: 'INSUFFICIENT_EVIDENCE', wins: 0, losses: 0, winRate: null, confirmed: false };
  }

  // 1) Preserve existing two-bar entry confirmation on latest closed candles
  const last = closedOnly[len - 1];
  const prev = closedOnly[len - 2];
  const currEval =
    precomputedEval !== undefined
      ? precomputedEval
      : mode === 'DIRECTIONAL'
        ? strategy.evaluateDirectionalSetup(closedOnly, symbol)
        : mode === 'SWING'
          ? strategy.evaluateSwingSetup(closedOnly, symbol)
          : strategy.evaluatePositionalSetup(closedOnly, symbol);
  if (!currEval) {
    return { passed: false, status: 'INSUFFICIENT_EVIDENCE', wins: 0, losses: 0, winRate: null, confirmed: false };
  }

  const confirmed =
    currEval.direction === SetupDirection.BUY
      ? last.close > last.open && last.close >= prev.close
      : last.close < last.open && last.close <= prev.close;
  if (!confirmed) {
    return { passed: false, status: 'INSUFFICIENT_EVIDENCE', wins: 0, losses: 0, winRate: null, confirmed: false };
  }

  // 2) Realistic historical backtest with costs, slippage, gap-through stops, drawdown, and walk-forward
  const evaluator: SignalEvaluatorFn = (slice: OhlcvBar[]) =>
    mode === 'DIRECTIONAL'
      ? strategy.evaluateDirectionalSetup(slice, symbol)
      : mode === 'SWING'
        ? strategy.evaluateSwingSetup(slice, symbol)
        : strategy.evaluatePositionalSetup(slice, symbol);

  const report = runHistoricalBacktest(closedOnly, evaluator, {
    minWarmupBars: mode === 'POSITIONAL' ? 102 : 52,
    config: {
      lookbackBars: 75,
      stepBars: mode === 'POSITIONAL' ? 8 : 5,
      holdWindowBars: mode === 'POSITIONAL' ? 25 : 15,
    },
  });

  return {
    passed: report.passed,
    status: report.verdict,
    wins: report.overall.wins,
    losses: report.overall.losses,
    winRate: report.verdict === 'INSUFFICIENT_EVIDENCE' ? null : report.overall.winRatePercent,
    confirmed: true,
    report,
  };
}
