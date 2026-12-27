import { SetupDirection } from '@atp/types';
import { OhlcvBar } from './indicators';
import { runHistoricalBacktest, SignalEvaluatorFn } from './historical-backtest.engine';

function buildFixedDataset(count: number, fn: (i: number) => { open: number; high: number; low: number; close: number }): OhlcvBar[] {
  const start = new Date('2025-01-01T09:15:00.000Z').getTime();
  const out: OhlcvBar[] = [];
  for (let i = 0; i < count; i++) {
    const p = fn(i);
    out.push({
      openTime: new Date(start + i * 86_400_000).toISOString(),
      open: p.open,
      high: p.high,
      low: p.low,
      close: p.close,
      volume: 120_000,
      isClosed: true,
    });
  }
  return out;
}

describe('HistoricalBacktestEngine', () => {
  it('computes net profitability, drawdown, profit factor, R-multiple, and walk-forward windows on a winning dataset', () => {
    const bars = buildFixedDataset(120, (i) => {
      const base = 100 + i * 1.2;
      return { open: base - 0.3, high: base + 2.5, low: base - 0.8, close: base + 0.5 };
    });

    const alwaysBuy: SignalEvaluatorFn = (slice) => {
      const c = slice[slice.length - 1].close;
      return {
        direction: SetupDirection.BUY,
        entryZone: { min: c - 2, max: c + 2 },
        stopLoss: c - 5,
        targets: [c + 3],
      };
    };

    const report = runHistoricalBacktest(bars, alwaysBuy, {
      minWarmupBars: 30,
      config: { lookbackBars: 80, stepBars: 6, holdWindowBars: 10 },
    });

    expect(report.verdict).toBe('VERIFIED');
    expect(report.passed).toBe(true);
    expect(report.overall.resolvedTrades).toBeGreaterThanOrEqual(5);
    expect(report.overall.winRatePercent).toBeGreaterThan(80);
    expect(report.overall.profitFactor).toBeGreaterThan(1);
    expect(report.overall.expectancyPercent).toBeGreaterThan(0);
    expect(report.overall.avgRMultiple).toBeGreaterThan(0);
    expect(report.overall.maxConsecutiveWins).toBeGreaterThanOrEqual(1);
    expect(report.walkForwardWindows).toHaveLength(2);
    expect(report.inSample.resolvedTrades + report.outOfSample.resolvedTrades).toBe(report.overall.resolvedTrades);
  });

  it('rejects a strategy with high nominal win rate if net expectancy after costs/drawdown is negative', () => {
    // Small +0.05% targets with high brokerage/slippage costs -> wins > 70% before costs, negative net expectancy!
    const bars = buildFixedDataset(120, (i) => ({
      open: 100,
      high: 100.3,
      low: 99.8,
      close: 100.05 + (i % 2) * 0.05,
    }));

    const microScalp: SignalEvaluatorFn = (slice) => {
      const c = slice[slice.length - 1].close;
      return {
        direction: SetupDirection.BUY,
        entryZone: { min: c - 0.5, max: c + 0.5 },
        stopLoss: c - 2,
        targets: [c + 0.1],
      };
    };

    const report = runHistoricalBacktest(bars, microScalp, {
      minWarmupBars: 30,
      config: { lookbackBars: 75, stepBars: 5, brokeragePerSidePercent: 0.15, slippagePerSidePercent: 0.1 },
    });

    expect(report.verdict).toBe('LOW_PROBABILITY');
    expect(report.passed).toBe(false);
    expect(report.overall.expectancyPercent).toBeLessThanOrEqual(0);
  });

  it('returns INSUFFICIENT_EVIDENCE when resolved trade sample is inadequate', () => {
    const bars = buildFixedDataset(70, () => ({ open: 100, high: 101, low: 99, close: 100 }));
    const rareSignal: SignalEvaluatorFn = (slice) =>
      slice.length === 55
        ? { direction: SetupDirection.BUY, entryZone: { min: 99, max: 101 }, stopLoss: 95, targets: [105] }
        : null;

    const report = runHistoricalBacktest(bars, rareSignal, {
      minWarmupBars: 50,
      config: { lookbackBars: 65, minResolvedTrades: 3 },
    });

    expect(report.verdict).toBe('INSUFFICIENT_EVIDENCE');
  });

  it('models gap-through stop loss conservatively using gap open price', () => {
    const bars = buildFixedDataset(70, (i) => {
      if (i === 57) return { open: 85, high: 86, low: 84, close: 85 }; // Gap down well below SL 95
      return { open: 100, high: 101, low: 99, close: 100 };
    });
    const singleSignal: SignalEvaluatorFn = (slice) =>
      slice.length === 56
        ? { direction: SetupDirection.BUY, entryZone: { min: 99, max: 101 }, stopLoss: 95, targets: [106] }
        : null;

    const report = runHistoricalBacktest(bars, singleSignal, {
      minWarmupBars: 50,
      config: { lookbackBars: 65, stepBars: 1, minResolvedTrades: 1 },
    });

    expect(report.trades).toHaveLength(1);
    expect(report.trades[0].outcome).toBe('STOP_HIT');
    expect(report.trades[0].exitPrice).toBe(85);
  });
});
