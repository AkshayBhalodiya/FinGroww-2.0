import { OhlcvBar } from '../strategy/indicators';
import { evaluateEntry } from './entry-rules';

const bar = (i: number, extra: Partial<OhlcvBar> = {}): OhlcvBar => ({
  openTime: new Date(Date.UTC(2026, 10, 2, 3, 45) + i * 15 * 60_000).toISOString(),
  open: 100, high: 101, low: 99, close: 100, volume: 100, isClosed: true, ...extra,
});
const bars = Array.from({ length: 20 }, (_, i) => bar(i));
const good = {
  bars15m: bars,
  livePrice: 101.5,
  quoteAgeSeconds: 5,
  ema20: 101,
  ema20Prev: 100.5,
  ema50: 100,
  sessionVwap: 100,
  avgVolume20: 100,
  latestVolume: 150,
  maxQuoteAgeSeconds: 60,
};

describe('evaluateEntry', () => {
  it('all conditions met gives BUY with stop 1.5 ATR below and targets at 1.5R and 2R', () => {
    // ATR(14) = 2, so the stop is 101.5 - 3 = 98.5, R = 3
    expect(evaluateEntry(good)).toEqual({ signal: 'BUY', stop: 98.5, target1: 106, target2: 107.5 });
  });

  it('stop is at least 0.2% below entry', () => {
    const flat = Array.from({ length: 20 }, (_, i) => bar(i, { high: 100.05, low: 99.95 }));
    const r = evaluateEntry({ ...good, bars15m: flat, livePrice: 100.5, ema20: 100.5, ema20Prev: 100.2, sessionVwap: 100 });
    expect(r.signal).toBe('BUY');
    expect(r.stop).toBeCloseTo(100.5 - 0.002 * 100.5, 2);
  });

  it('quote 61s old with a 60s limit is STALE_FEED (Review Focus 2)', () => {
    expect(evaluateEntry({ ...good, quoteAgeSeconds: 61 })).toEqual({ signal: null, reason: 'STALE_FEED' });
  });

  it('volume ratio 1.19 is NO_SETUP', () => {
    expect(evaluateEntry({ ...good, latestVolume: 119 })).toEqual({ signal: null, reason: 'NO_SETUP' });
  });

  it('an open bar is never used (Review Focus 1)', () => {
    const open = bar(20, { high: 500, low: 1, isClosed: false });
    expect(evaluateEntry({ ...good, bars15m: [...bars, open] })).toEqual(evaluateEntry(good));
  });
});
