import { DataFreshness } from '@atp/types';
import {
  computeAtr,
  computeEma,
  computeRelativeVolume,
  computeVwap,
  OhlcvBar,
} from './indicators';
import { BreakoutStrategyService } from './breakout-strategy.service';

function makeGoldenUptrendBars(count: number): OhlcvBar[] {
  const bars: OhlcvBar[] = [];
  for (let i = 0; i < count; i++) {
    const base = 100 + i * 1.2;
    const isLast = i === count - 1;
    bars.push({
      openTime: new Date(Date.now() - (count - i) * 15 * 60 * 1000).toISOString(),
      open: base,
      high: isLast ? base + 8 : base + 1.5,
      low: base - 1.0,
      close: isLast ? base + 7.5 : base + 0.8,
      volume: isLast ? 50000 : 20000,
      isClosed: true,
    });
  }
  return bars;
}

describe('Technical Indicators & BreakoutStrategyService', () => {
  const service = new BreakoutStrategyService();

  it('returns null during indicator warm-up periods without fabricating values', () => {
    expect(computeEma([100, 102, 104], 20)).toBeNull();
    expect(computeRelativeVolume([1000, 2000], 20)).toBeNull();
    expect(computeAtr(makeGoldenUptrendBars(5), 14)).toBeNull();
  });

  it('computes VWAP, EMA, ATR, and Relative Volume accurately', () => {
    const bars = makeGoldenUptrendBars(55);
    const ema20 = computeEma(bars.map((b) => b.close), 20);
    const ema50 = computeEma(bars.map((b) => b.close), 50);
    const vwap = computeVwap(bars.slice(-20));
    const atr14 = computeAtr(bars, 14);
    const relVol = computeRelativeVolume(bars.map((b) => b.volume), 20);

    expect(ema20).not.toBeNull();
    expect(ema50).not.toBeNull();
    expect(ema20!).toBeGreaterThan(ema50!);
    expect(vwap).not.toBeNull();
    expect(atr14).toBeGreaterThan(0);
    expect(relVol).toBe(2.5);
  });

  it('evaluates golden-candle bullish breakout as CANDIDATE with valid stop and targets', () => {
    const bars = makeGoldenUptrendBars(55);
    const res = service.evaluateBullishBreakout(bars, {
      feedFreshness: DataFreshness.DELAYED,
      lookback: 20,
      volumeMultiplier: 1.5,
      marketAligned: true,
    });

    expect(res.band).toBe('CANDIDATE');
    expect(res.score).toBe(100);
    expect(res.passedRules).toContain('CLOSE_ABOVE_PRIOR_20_HIGH');
    expect(res.passedRules).toContain('VOLUME_EXPANSION');
    expect(res.levels).toBeDefined();
    expect(res.levels!.stop).toBeLessThan(res.levels!.entry);
    expect(res.levels!.target1).toBeGreaterThan(res.levels!.entry);
    expect(res.levels!.target2).toBeGreaterThan(res.levels!.target1);
  });

  it('rejects evaluation on stale feed or insufficient lookback', () => {
    const bars = makeGoldenUptrendBars(55);
    const staleRes = service.evaluateBullishBreakout(bars, { feedFreshness: DataFreshness.STALE });
    expect(staleRes.band).toBe('REJECTED');
    expect(staleRes.rejectedReasons).toContain('STALE_FEED');

    const shortRes = service.evaluateBullishBreakout(makeGoldenUptrendBars(15));
    expect(shortRes.band).toBe('REJECTED');
    expect(shortRes.rejectedReasons).toContain('INSUFFICIENT_LOOKBACK');
  });
});
