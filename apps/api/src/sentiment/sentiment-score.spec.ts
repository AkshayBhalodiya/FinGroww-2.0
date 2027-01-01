import { scoreSentiment, SentimentInput } from './sentiment-score';

/** Bars on one IST morning, each closing `step` above the one before. */
function bars(step: number, count = 30) {
  return Array.from({ length: count }, (_, i) => {
    const close = 25_000 + i * step;
    return { time: new Date(Date.UTC(2027, 0, 4, 4, i * 5)), high: close + 5, low: close - 5, close };
  });
}

const input = (over: Partial<SentimentInput> = {}): SentimentInput => ({
  underlying: 'NIFTY', bars: bars(10), dayChangePct: 1.2, pcr: 1.4, advances: 40, declines: 0, ...over,
});

describe('scoreSentiment', () => {
  it('reaches +100 when every reading is strongly up', () => {
    const result = scoreSentiment(input());
    expect(result.score).toBe(100);
    expect(result.label).toBe('STRONGLY BULLISH');
    expect(result.factors.map((f) => f.score)).toEqual([25, 20, 20, 15, 20]);
    expect(result.factors[3].value).toBe(1.4);
  });

  it('turns negative when every reading is down', () => {
    const result = scoreSentiment(input({ bars: bars(-10), dayChangePct: -1.5, pcr: 0.6, advances: 0, declines: 40 }));
    expect(result.score).toBe(-100);
    expect(result.label).toBe('STRONGLY BEARISH');
  });

  it('leaves out what it does not know instead of guessing', () => {
    const result = scoreSentiment(input({ bars: [], pcr: null, advances: 0, declines: 0 }));
    expect(result.factors.map((f) => f.score)).toEqual([null, null, 20, null, null]);
    expect(result.label).toBe('NOT ENOUGH DATA');
    expect(result.barTime).toBeNull();
  });

  it('averages only the latest session', () => {
    const earlier = bars(0).map((b) => ({ ...b, time: new Date(b.time.getTime() - 3 * 86_400_000), close: 10, high: 10, low: 10 }));
    const result = scoreSentiment(input({ bars: [...earlier, ...bars(0)] }));
    expect(result.factors[0].value).toBe(0);
  });

  it('carries the price and the open-interest levels beside the score', () => {
    const result = scoreSentiment(input({ support: 25_000, resistance: 25_500 }));
    expect([result.price, result.dayChangePct, result.support, result.resistance]).toEqual([25_290, 1.2, 25_000, 25_500]);
  });

  it('reads volatility from the 5-minute ATR as a share of the price', () => {
    // Bars 10 points high and low with no drift: ATR 10 on 25,000 is 0.04%.
    const quiet = scoreSentiment(input({ bars: bars(0) }));
    expect([quiet.atr, quiet.atrPct, quiet.volatility]).toEqual([10, 0.04, 'QUIET']);
    const wide = (half: number) => bars(0).map((b) => ({ ...b, high: b.close + half, low: b.close - half }));
    expect(scoreSentiment(input({ bars: wide(20) })).volatility).toBe('NORMAL');
    expect(scoreSentiment(input({ bars: wide(40) })).volatility).toBe('HIGH');
  });

  it('says nothing about volatility without enough bars, and carries the days to expiry', () => {
    const result = scoreSentiment(input({ bars: bars(0, 10), daysToExpiry: 4 }));
    expect([result.atr, result.atrPct, result.volatility, result.daysToExpiry]).toEqual([null, null, null, 4]);
  });

  it('gives no price or level it does not have', () => {
    const result = scoreSentiment(input({ bars: [], dayChangePct: null }));
    expect([result.price, result.dayChangePct, result.support, result.resistance]).toEqual([null, null, null, null]);
  });
});
