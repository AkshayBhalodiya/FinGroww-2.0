import { OhlcvBar } from './indicators';
import {
  computeAdx,
  computeMacd,
  computeRsi,
  computeSessionVwap,
  computeSupertrend,
} from './indicators-extended';
import golden from './fixtures/indicators.json';
import input from './fixtures/input-bars.json';

const bars = (Array.isArray(input) ? input : (input as { bars: OhlcvBar[] }).bars) as OhlcvBar[];
const closes = bars.map((b) => b.close);
const expected = golden as unknown as Record<string, number[]>;

function expectLast20(actual: number[], key: string) {
  expect(actual).toHaveLength(bars.length);
  const want = expected[key].slice(-20);
  actual.slice(-20).forEach((value, i) => {
    expect(Math.abs(value - want[i])).toBeLessThanOrEqual(0.01);
  });
}

function bar(openTime: string, price: number, volume = 100): OhlcvBar {
  return { openTime, open: price, high: price + 1, low: price - 1, close: price, volume };
}

describe('extended indicators', () => {
  it('computeRsi matches FinGroww', () => {
    expectLast20(computeRsi(closes), 'rsi14');
  });

  it('computeRsi is NaN for the first period values', () => {
    const rsi = computeRsi(closes, 14);
    expect(rsi.slice(0, 14).every(Number.isNaN)).toBe(true);
    expect(Number.isNaN(rsi[14])).toBe(false);
  });

  it('computeAdx matches FinGroww and is NaN during warm-up', () => {
    const adx = computeAdx(bars);
    expectLast20(adx, 'adx14');
    expect(adx.slice(0, 27).every(Number.isNaN)).toBe(true);
    expect(Number.isNaN(adx[27])).toBe(false);
  });

  it('computeSupertrend matches FinGroww direction and level', () => {
    const st = computeSupertrend(bars);
    expectLast20(st.map((s) => s.direction), 'supertrendDir');
    expectLast20(st.map((s) => s.value), 'supertrendValue');
  });

  it('computeMacd matches FinGroww', () => {
    const { macd, signal, hist } = computeMacd(closes);
    expectLast20(macd, 'macd');
    expectLast20(signal, 'macdSignal');
    expectLast20(hist, 'macdHist');
  });

  it('computeSessionVwap matches FinGroww', () => {
    expectLast20(computeSessionVwap(bars), 'sessionVwap');
  });

  it('computeSessionVwap resets at 00:00 IST', () => {
    // 18:29Z is 23:59 IST; 18:31Z is 00:01 IST on the next day.
    const vwap = computeSessionVwap([
      bar('2026-11-02T18:29:00.000Z', 100),
      bar('2026-11-02T18:31:00.000Z', 200),
    ]);
    expect(vwap).toEqual([100, 200]);
  });

  it('computeSessionVwap is NaN until the day has volume', () => {
    const vwap = computeSessionVwap([bar('2026-11-02T03:45:00.000Z', 100, 0)]);
    expect(Number.isNaN(vwap[0])).toBe(true);
  });
});
