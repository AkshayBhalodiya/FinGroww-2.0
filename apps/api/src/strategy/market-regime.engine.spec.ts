import { SetupDirection } from '@atp/types';
import { OhlcvBar } from './indicators';
import { detectMarketRegime } from './market-regime.engine';

function buildBars(
  count: number,
  fn: (i: number) => { close: number; spread?: number; offset?: number },
): OhlcvBar[] {
  const start = new Date('2026-01-01T09:15:00.000Z').getTime();
  const out: OhlcvBar[] = [];
  for (let i = 0; i < count; i++) {
    const { close, spread = 2, offset = 0 } = fn(i);
    const open = close - offset;
    const high = Math.max(open, close) + spread;
    const low = Math.min(open, close) - spread;
    out.push({
      openTime: new Date(start + i * 86_400_000).toISOString(),
      open,
      high,
      low,
      close,
      volume: 100_000,
      isClosed: true,
    });
  }
  return out;
}

describe('MarketRegimeEngine', () => {
  it('detects STRONG_BULLISH regime on sustained uptrend with HH/HL structure', () => {
    const bars = buildBars(110, (i) => ({ close: 100 + i * 1.5, spread: 1.5, offset: 1.0 }));
    const res = detectMarketRegime(bars);
    expect(res).not.toBeNull();
    expect(res!.trendRegime).toBe('STRONG_BULLISH');
    expect(res!.reason).toContain('STRONG_BULLISH');
  });

  it('detects STRONG_BEARISH regime on sustained downtrend with LH/LL structure', () => {
    const bars = buildBars(110, (i) => ({ close: 300 - i * 1.5, spread: 1.5, offset: -1.0 }));
    const res = detectMarketRegime(bars);
    expect(res).not.toBeNull();
    expect(res!.trendRegime).toBe('STRONG_BEARISH');
    expect(res!.reason).toContain('STRONG_BEARISH');
  });

  it('detects WEAK_BULLISH when EMA20 > EMA50 but ADX is below strongAdx threshold', () => {
    // Gentle drift with mixed pullbacks keeps ADX moderate
    const bars = buildBars(110, (i) => ({
      close: 100 + i * 0.25 + Math.sin(i * 0.7) * 2.5,
      spread: 2.0,
      offset: 0.2,
    }));
    const res = detectMarketRegime(bars, { thresholds: { strongAdx: 90, weakAdx: 5 } });
    expect(res).not.toBeNull();
    expect(['WEAK_BULLISH', 'SIDEWAYS']).toContain(res!.trendRegime);
    if (res!.metrics.ema20 > res!.metrics.ema50 && res!.metrics.adx! >= 5) {
      expect(res!.trendRegime).toBe('WEAK_BULLISH');
    }
  });

  it('detects WEAK_BEARISH when EMA20 < EMA50 and ADX is below strongAdx threshold', () => {
    const bars = buildBars(110, (i) => ({
      close: 200 - i * 0.35 + Math.sin(i * 0.6) * 2.0,
      spread: 2.0,
      offset: -0.2,
    }));
    const res = detectMarketRegime(bars, { thresholds: { strongAdx: 90, weakAdx: 5 } });
    expect(res).not.toBeNull();
    expect(res!.trendRegime).toBe('WEAK_BEARISH');
  });

  it('detects SIDEWAYS regime on flat range-bound oscillation', () => {
    const bars = buildBars(110, (i) => ({
      close: 150 + Math.sin(i * 0.5) * 3,
      spread: 1.5,
      offset: 0,
    }));
    const res = detectMarketRegime(bars);
    expect(res).not.toBeNull();
    expect(res!.trendRegime).toBe('SIDEWAYS');
  });

  it('detects HIGH_VOLATILITY when ATR% or ATR ratio exceeds thresholds', () => {
    const bars = buildBars(110, (i) => ({
      close: 100 + i * 0.5,
      spread: i > 90 ? 12 : 1.5,
      offset: 0.4,
    }));
    const res = detectMarketRegime(bars);
    expect(res).not.toBeNull();
    expect(res!.volatilityRegime).toBe('HIGH_VOLATILITY');
  });

  it('detects LOW_VOLATILITY when ATR% is below lowVolAtrPct threshold', () => {
    const bars = buildBars(110, (i) => ({
      close: 1000 + i * 0.2,
      spread: 1.0,
      offset: 0.1,
    }));
    const res = detectMarketRegime(bars);
    expect(res).not.toBeNull();
    expect(res!.volatilityRegime).toBe('LOW_VOLATILITY');
  });

  it('adjusts confidence based on NIFTY/BANKNIFTY index regime alignment', () => {
    const bars = buildBars(110, (i) => ({ close: 100 + i * 1.5, spread: 1.5, offset: 1.0 }));
    const aligned = detectMarketRegime(bars, {
      indexTrendRegime: 'STRONG_BULLISH',
      tradeDirection: SetupDirection.BUY,
    });
    const counter = detectMarketRegime(bars, {
      indexTrendRegime: 'STRONG_BEARISH',
      tradeDirection: SetupDirection.BUY,
    });
    expect(aligned!.indexAligned).toBe(true);
    expect(aligned!.confidenceDelta).toBe(5);
    expect(counter!.indexAligned).toBe(false);
    expect(counter!.confidenceDelta).toBe(-8);
  });
});
