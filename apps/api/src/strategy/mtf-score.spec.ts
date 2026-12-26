import { OhlcvBar } from './indicators';
import { scoreMtfSetup } from './mtf-score';
import golden from './fixtures/mtf-score.json';
import input from './fixtures/input-bars.json';

interface GoldenCase {
  n15: number;
  livePrice: number;
  pcr: number | null;
  source: {
    decision: 'LONG' | 'SHORT' | 'NO_TRADE';
    trend_1h: number;
    structure_15m: number;
    breakout_volume_fib: number;
    entry_5m: number;
    options_oi_pcr: number;
    total_score: number;
  };
}

const data = golden as unknown as { bars1h: OhlcvBar[]; bars5m: OhlcvBar[]; cases: GoldenCase[] };
const bars15m = (Array.isArray(input) ? input : (input as { bars: OhlcvBar[] }).bars) as OhlcvBar[];

function run(c: GoldenCase) {
  return scoreMtfSetup({
    bars1h: data.bars1h.slice(0, Math.floor(c.n15 / 4)),
    bars15m: bars15m.slice(0, c.n15),
    bars5m: data.bars5m.slice(0, 3 * c.n15),
    livePrice: c.livePrice,
    optionsData: c.pcr === null ? undefined : { pcr: c.pcr },
  });
}

describe('scoreMtfSetup', () => {
  data.cases.forEach((c, i) => {
    it(`case ${i} matches FinGroww points (D5)`, () => {
      const r = run(c);
      if (c.source.decision === 'NO_TRADE') {
        expect(r.decision).toBe('NO_TRADE');
        expect(r.total).toBe(0);
        return;
      }
      expect(r.points.trend1h).toBe(c.source.trend_1h);
      expect(r.points.structure15m).toBe(c.source.structure_15m);
      expect(r.points.breakout).toBe(c.source.breakout_volume_fib);
      expect(r.points.entry5m).toBe(c.source.entry_5m);
      if (c.pcr !== null) {
        expect(r.points.options).toBe(c.source.options_oi_pcr);
        expect(r.total).toBe(c.source.total_score);
      } else {
        // FinGroww gives a neutral 5 without pcr; D2 gives 0 and drops the 10-point component.
        expect(c.source.options_oi_pcr).toBe(5);
        expect(r.points.options).toBe(0);
        expect(r.total).toBe(c.source.total_score - 5);
      }
      if (r.total >= r.threshold) expect(r.decision).toBe(c.source.decision);
      else expect(r.decision).toBe('NO_TRADE');
    });
  });

  it('without options data: maxPossible 90, optionsAvailable false, threshold 67.5', () => {
    const r = run(data.cases[0]);
    expect(r.maxPossible).toBe(90);
    expect(r.optionsAvailable).toBe(false);
    expect(r.points.options).toBe(0);
    expect(r.threshold).toBe(67.5);
  });

  it('with options data: maxPossible 100, threshold 75', () => {
    const r = run(data.cases[1]);
    expect(r.maxPossible).toBe(100);
    expect(r.optionsAvailable).toBe(true);
    expect(r.threshold).toBe(75);
  });

  it('invalid live price gives NO_TRADE with total 0', () => {
    for (const livePrice of [0, -1, NaN]) {
      const r = scoreMtfSetup({
        bars1h: data.bars1h,
        bars15m,
        bars5m: data.bars5m,
        livePrice,
      });
      expect(r.decision).toBe('NO_TRADE');
      expect(r.total).toBe(0);
    }
  });

  it('fewer than 20 closed 15m bars gives NO_TRADE', () => {
    const r = scoreMtfSetup({
      bars1h: data.bars1h,
      bars15m: bars15m.slice(0, 19),
      bars5m: data.bars5m,
      livePrice: 1000,
    });
    expect(r.decision).toBe('NO_TRADE');
    expect(r.total).toBe(0);
  });

  it('ignores an open 15m bar (Review Focus 1)', () => {
    const last = bars15m[bars15m.length - 1];
    const open: OhlcvBar = { ...last, openTime: '2026-11-12T03:45:00.000Z', volume: 9_999_999, isClosed: false };
    const base = { bars1h: data.bars1h, bars5m: data.bars5m, livePrice: last.close * 1.002 };
    expect(scoreMtfSetup({ ...base, bars15m: [...bars15m, open] })).toEqual(scoreMtfSetup({ ...base, bars15m }));
  });
});
