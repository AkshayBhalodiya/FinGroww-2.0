import { SetupDirection } from '@atp/types';
import { OhlcvBar } from './indicators';
import { buildSignalExplanation } from './signal-explanation.engine';
import { detectMarketRegime } from './market-regime.engine';

function buildBars(count: number, step = 1.2, base = 100): OhlcvBar[] {
  const start = new Date('2026-01-01T09:15:00.000Z').getTime();
  return Array.from({ length: count }, (_, i) => {
    const close = base + i * step;
    return {
      openTime: new Date(start + i * 86_400_000).toISOString(),
      open: close - step * 0.4,
      high: close + Math.abs(step) + 1,
      low: close - Math.abs(step) - 1,
      close,
      volume: 100_000,
      isClosed: true,
    };
  });
}

describe('SignalExplanationEngine', () => {
  it('builds a complete grounded BUY explanation with S/R, targets, and position quantity', () => {
    const bars = buildBars(110, 1.2, 100);
    const regime = detectMarketRegime(bars, {
      indexTrendRegime: 'STRONG_BULLISH',
      tradeDirection: SetupDirection.BUY,
    });
    const exp = buildSignalExplanation({
      direction: SetupDirection.BUY,
      overallConfidenceScore: 86,
      closedBars: bars,
      price: 230,
      ema20: 224,
      ema50: 210,
      ema100: 195,
      supertrendDir: 1,
      adx: 28,
      rsi: 56,
      macdHist: 1.4,
      vwap: 226,
      atr: 4,
      relVol: 1.35,
      scoreComponents: { trend: 28, momentum: 22, volume: 18, structure: 18 },
      regime,
      entryPrice: 230,
      stopLoss: 220,
      targets: [240, 248, 256],
      riskRewardRatio: 1.8,
      invalidationConditions: ['Close below ₹220 invalidates bullish setup'],
      riskBudget: { capital: 100000, riskPerTradePercent: 1 }, // ₹1000 risk / ₹10 SL = 100 qty
    });

    expect(exp.direction).toBe('BUY');
    expect(exp.overallConfidenceScore).toBe(86);
    expect(exp.marketRegime.trendRegime).toBe('STRONG_BULLISH');
    expect(exp.trendConfirmation).toContain('EMA20=₹224');
    expect(exp.indicatorContributions.length).toBeGreaterThanOrEqual(4);
    expect(exp.volumeConfirmation.status).toBe('CONFIRMED');
    expect(exp.supportAndResistance.support.length).toBeGreaterThan(0);
    expect(exp.targets).toEqual({ target1: 240, target2: 248, target3: 256 });
    expect(exp.positionQuantity).toBe(100);
    expect(exp.reasonsSupporting.length).toBeGreaterThan(0);
    expect(exp.rejectionReason).toBeNull();
  });

  it('builds a clear HOLD / rejected explanation when trade is rejected', () => {
    const bars = buildBars(110, 0, 150);
    const exp = buildSignalExplanation({
      direction: 'HOLD',
      overallConfidenceScore: 0,
      closedBars: bars,
      price: 150,
      ema20: 150,
      ema50: 150,
      atr: 2,
      relVol: 0.6,
      rejectionReason: 'Market regime is SIDEWAYS and relative volume (0.6x) is below 0.85x gate',
    });

    expect(exp.direction).toBe('HOLD');
    expect(exp.positionQuantity).toBe(0);
    expect(exp.entryPrice).toBeNull();
    expect(exp.stopLoss).toBeNull();
    expect(exp.rejectionReason).toContain('SIDEWAYS');
    expect(exp.reasonsAgainst[0]).toContain('SIDEWAYS');
  });
});
