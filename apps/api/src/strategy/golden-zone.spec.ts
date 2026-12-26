import { OhlcvBar } from './indicators';
import { evaluateGoldenZone, MIN_SAMPLE } from './golden-zone';
import golden from './fixtures/golden-zone.json';
import input from './fixtures/input-bars.json';

type Check = 'PASS' | 'FAIL' | 'NA';
interface Sequence {
  id: string;
  dir: 'long' | 'short';
  count: number;
  checks: { rsi: Check; vwap: Check; ema9_21: Check; volume: Check; supertrend: Check; cpr: Check };
  score: number;
  leg: { from: number; to: number } | null;
  zone: { low: number; high: number } | null;
  state: string;
  backtest: { samples: number; hitRate: number | null };
}

const sequences = (golden as unknown as { sequences: Sequence[] }).sequences;
const bars = (Array.isArray(input) ? input : (input as { bars: OhlcvBar[] }).bars) as OhlcvBar[];

function istDay(openTime: string): string {
  return new Date(Date.parse(openTime) + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
}

describe('evaluateGoldenZone', () => {
  sequences.forEach((s) => {
    it(`${s.id}: checks, score, leg, zone, state and backtest match FinGroww (D5)`, () => {
      const r = evaluateGoldenZone(bars.slice(0, s.count), s.dir === 'long' ? 'LONG' : 'SHORT');
      expect(r.checks).toEqual(s.checks);
      expect(Math.abs(r.score - s.score)).toBeLessThanOrEqual(0.01);
      if (s.leg) {
        expect(Math.abs((r.leg as { from: number }).from - s.leg.from)).toBeLessThanOrEqual(0.01);
        expect(Math.abs((r.leg as { to: number }).to - s.leg.to)).toBeLessThanOrEqual(0.01);
      } else {
        expect(r.leg).toBeNull();
      }
      if (s.zone) {
        expect(Math.abs((r.zone as { low: number }).low - s.zone.low)).toBeLessThanOrEqual(0.01);
        expect(Math.abs((r.zone as { high: number }).high - s.zone.high)).toBeLessThanOrEqual(0.01);
      } else {
        expect(r.zone).toBeNull();
      }
      expect(r.state).toBe(s.state);
      expect(r.backtest.samples).toBe(s.backtest.samples);
      expect(r.backtest.hitRate).toBe(s.backtest.hitRate);
      expect(r.backtest.minSample).toBe(MIN_SAMPLE);
    });
  });

  it('hitRate is null whenever samples are below MIN_SAMPLE', () => {
    for (let i = 30; i <= bars.length; i++) {
      const r = evaluateGoldenZone(bars.slice(0, i), 'SHORT');
      if (r.backtest.samples < MIN_SAMPLE) expect(r.backtest.hitRate).toBeNull();
    }
  });

  it('COMPLETED does not return to WAIT within the same IST session', () => {
    for (const dir of ['LONG', 'SHORT'] as const) {
      for (let i = 30; i < bars.length - 1; i++) {
        const a = evaluateGoldenZone(bars.slice(0, i + 1), dir).state;
        const b = evaluateGoldenZone(bars.slice(0, i + 2), dir).state;
        if (a === 'COMPLETED' && istDay(bars[i].openTime) === istDay(bars[i + 1].openTime)) {
          expect(b).not.toBe('WAIT');
        }
      }
    }
  });

  it('ignores an open bar (Review Focus 1)', () => {
    const open: OhlcvBar = { ...bars[119], openTime: '2026-11-12T03:45:00.000Z', volume: 9_999_999, isClosed: false };
    expect(evaluateGoldenZone([...bars.slice(0, 120), open], 'LONG')).toEqual(
      evaluateGoldenZone(bars.slice(0, 120), 'LONG'),
    );
  });
});
