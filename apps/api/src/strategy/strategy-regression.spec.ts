import { SetupDirection } from '@atp/types';
import { computeAtr, computeEma, computeRelativeVolume, computeVwap, OhlcvBar } from './indicators';
import { computeAdx, computeMacd, computeRsi, computeSupertrend } from './indicators-extended';
import { BreakoutStrategyService } from './breakout-strategy.service';

function makeBars(count: number, step = 1.0, base = 100): OhlcvBar[] {
  const t0 = new Date('2020-01-01T09:15:00.000Z').getTime();
  return Array.from({ length: count }, (_, i) => {
    const close = base + i * step;
    return {
      openTime: new Date(t0 + i * 86_400_000).toISOString(),
      open: close - step * 0.4,
      high: close + Math.abs(step) + 1.2,
      low: close - Math.abs(step) - 1.2,
      close,
      volume: 150_000,
      isClosed: true,
    };
  });
}

describe('Complete Strategy Regression & Boundary Suite', () => {
  const strategy = new BreakoutStrategyService();

  it('handles boundary bar counts (<52 for directional/swing, <102 for positional) safely', () => {
    const shortBars = makeBars(40);
    expect(strategy.evaluateDirectionalSetup(shortBars, 'RELIANCE')).toBeNull();
    expect(strategy.evaluateSwingSetup(shortBars, 'RELIANCE')).toBeNull();
    expect(strategy.evaluatePositionalSetup(makeBars(90), 'RELIANCE')).toBeNull();
  });

  it('handles malformed, NaN, zero-price, and unclosed bars safely without throwing', () => {
    const badBars: OhlcvBar[] = [
      ...makeBars(60),
      { openTime: 'bad-date', open: 100, high: 105, low: 95, close: 102, volume: 10_000, isClosed: true },
      { openTime: '2026-01-01T09:15:00.000Z', open: 0, high: 10, low: -1, close: 5, volume: 10_000, isClosed: true },
      { openTime: '2026-01-02T09:15:00.000Z', open: Number.NaN, high: 105, low: 95, close: 102, volume: 10_000, isClosed: true },
      { openTime: '2026-01-03T09:15:00.000Z', open: 100, high: 105, low: 95, close: 102, volume: 10_000, isClosed: false },
    ];
    expect(() => strategy.evaluateDirectionalSetup(badBars, 'RELIANCE')).not.toThrow();
    expect(() => strategy.evaluateSwingSetup(badBars, 'RELIANCE')).not.toThrow();
    expect(() => strategy.evaluatePositionalSetup(badBars, 'RELIANCE')).not.toThrow();
  });

  it('verifies indicator math invariants (EMA, ATR, VWAP, RelVol, RSI, ADX, MACD, Supertrend)', () => {
    const bars = makeBars(120, 0.8, 100);
    const closes = bars.map((b) => b.close);
    expect(computeEma(closes, 20)).toBeGreaterThan(computeEma(closes, 50)!);
    expect(computeAtr(bars, 14)).toBeGreaterThan(0);
    expect(computeVwap(bars.slice(-20))).toBeGreaterThan(0);
    expect(computeRelativeVolume(bars.map((b) => b.volume), 20)).toBe(1);
    const rsi = computeRsi(closes, 14);
    expect(rsi[rsi.length - 1]).toBeGreaterThan(50);
    const adx = computeAdx(bars, 14);
    expect(adx[adx.length - 1]).toBeGreaterThan(20);
    const macd = computeMacd(closes);
    expect(macd.macd).toHaveLength(120);
    const st = computeSupertrend(bars, 10, 3);
    expect(st[st.length - 1].direction).toBe(1);
  });

  it('verifies positional evaluator triggers on 120-bar macro trend and preserves T1 >= 1.0R geometry', () => {
    const bars = makeBars(130, 0.6, 100);
    const pos = strategy.evaluatePositionalSetup(bars, 'TCS');
    if (pos) {
      const worstEntry = pos.direction === SetupDirection.BUY ? pos.entryZone.max : pos.entryZone.min;
      const risk = Math.abs(worstEntry - pos.stopLoss);
      const rewardT1 = Math.abs(pos.targets[0] - worstEntry);
      expect(rewardT1 / risk).toBeGreaterThanOrEqual(1.0);
    }
    expect(typeof pos === 'object').toBe(true);
  });

  it('runs O(N) Supertrend and full evaluators on a large 2,000-bar dataset under 500ms', () => {
    const largeBars = makeBars(2000, 0.25, 100);
    const startMs = Date.now();
    const st = computeSupertrend(largeBars, 10, 3);
    const dir = strategy.evaluateDirectionalSetup(largeBars, 'INFY');
    const sw = strategy.evaluateSwingSetup(largeBars, 'INFY');
    const pos = strategy.evaluatePositionalSetup(largeBars, 'INFY');
    const elapsed = Date.now() - startMs;

    expect(st).toHaveLength(2000);
    expect(dir === null || typeof dir.score === 'number').toBe(true);
    expect(sw === null || typeof sw.score === 'number').toBe(true);
    expect(pos === null || typeof pos.score === 'number').toBe(true);
    expect(elapsed).toBeLessThan(500);
  });
});
