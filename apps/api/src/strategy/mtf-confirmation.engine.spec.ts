import { SetupDirection } from '@atp/types';
import { OhlcvBar } from './indicators';
import { evaluateMultiTimeframeConfirmation, MtfTimeframe } from './mtf-confirmation.engine';

function makeTrendBars(count: number, tfMs: number, endTimeMs: number, step: number, base = 100): OhlcvBar[] {
  const out: OhlcvBar[] = [];
  for (let i = 0; i < count; i++) {
    const openTimeMs = endTimeMs - (count - i) * tfMs;
    const close = base + i * step;
    out.push({
      openTime: new Date(openTimeMs).toISOString(),
      open: close - step * 0.4,
      high: close + Math.abs(step) * 0.6 + 0.5,
      low: close - Math.abs(step) * 0.6 - 0.5,
      close,
      volume: 50_000,
      isClosed: true,
    });
  }
  return out;
}

describe('MtfConfirmationEngine', () => {
  const signalTime = new Date('2026-06-15T10:00:00.000Z').getTime();

  it('detects BULLISH alignment across 5m, 15m, 1h, and 1d with positive confidence delta', () => {
    const candles: Record<MtfTimeframe, OhlcvBar[]> = {
      '5m': makeTrendBars(60, 5 * 60_000, signalTime, 0.5, 100),
      '15m': makeTrendBars(60, 15 * 60_000, signalTime, 0.8, 100),
      '1h': makeTrendBars(60, 60 * 60_000, signalTime, 1.2, 100),
      '1d': makeTrendBars(60, 86_400_000, signalTime, 2.0, 100),
    };
    const res = evaluateMultiTimeframeConfirmation(candles, {
      strategyKind: 'DIRECTIONAL',
      tradeDirection: SetupDirection.BUY,
      signalTimestamp: new Date(signalTime),
    });

    expect(res.alignment).toBe('BULLISH');
    expect(res.conflicting).toBe(false);
    expect(res.confidenceDelta).toBe(4);
    expect(res.explanations).toHaveLength(4);
    expect(res.explanations.every((e) => e.direction === 'BULLISH')).toBe(true);
  });

  it('reduces confidence when timeframes conflict', () => {
    const candles: Record<MtfTimeframe, OhlcvBar[]> = {
      '5m': makeTrendBars(60, 5 * 60_000, signalTime, 0.5, 100),
      '15m': makeTrendBars(60, 15 * 60_000, signalTime, 0.8, 100),
      '1h': makeTrendBars(60, 60 * 60_000, signalTime, -1.2, 300),
      '1d': makeTrendBars(60, 86_400_000, signalTime, -2.0, 400),
    };
    const res = evaluateMultiTimeframeConfirmation(candles, {
      strategyKind: 'POSITIONAL',
      tradeDirection: SetupDirection.BUY,
      signalTimestamp: new Date(signalTime),
    });

    expect(res.alignment).toBe('BEARISH');
    expect(res.conflicting).toBe(true);
    expect(res.confidenceDelta).toBe(-12);
  });

  it('handles missing and incomplete timeframes safely without crashing', () => {
    const candles: Partial<Record<MtfTimeframe, OhlcvBar[]>> = {
      '15m': makeTrendBars(10, 15 * 60_000, signalTime, 0.5, 100), // incomplete (< 20 bars)
      '1d': makeTrendBars(60, 86_400_000, signalTime, 2.0, 100),
    };
    const res = evaluateMultiTimeframeConfirmation(candles, {
      strategyKind: 'SWING',
      tradeDirection: SetupDirection.BUY,
      signalTimestamp: new Date(signalTime),
    });

    const m5 = res.explanations.find((e) => e.timeframe === '5m')!;
    const m15 = res.explanations.find((e) => e.timeframe === '15m')!;
    const d1 = res.explanations.find((e) => e.timeframe === '1d')!;
    expect(m5.direction).toBe('UNAVAILABLE');
    expect(m15.direction).toBe('UNAVAILABLE');
    expect(d1.direction).toBe('BULLISH');
    expect(res.alignment).toBe('BULLISH');
  });

  it('prevents look-ahead bias by excluding candles that close after signalTimestamp', () => {
    const futureEnd = signalTime + 45 * 86_400_000;
    const candles: Partial<Record<MtfTimeframe, OhlcvBar[]>> = {
      // Only 15 bars before signalTime, 45 bars in the future
      '1d': makeTrendBars(60, 86_400_000, futureEnd, 2.0, 100),
    };
    const res = evaluateMultiTimeframeConfirmation(candles, {
      signalTimestamp: new Date(signalTime),
    });
    const d1 = res.explanations.find((e) => e.timeframe === '1d')!;
    expect(d1.barCount).toBe(15);
    expect(d1.direction).toBe('UNAVAILABLE');
  });
});
