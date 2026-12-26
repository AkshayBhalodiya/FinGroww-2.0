import { OhlcvBar } from './indicators';
import { computeConfluence } from './confluence';
import golden from './fixtures/confluence.json';
import input from './fixtures/input-bars.json';

const bars = (Array.isArray(input) ? input : (input as { bars: OhlcvBar[] }).bars) as OhlcvBar[];

describe('computeConfluence', () => {
  it('matches FinGroww for the last 10 bars', () => {
    for (let i = bars.length - 10; i < bars.length; i++) {
      const result = computeConfluence(bars.slice(0, i + 1));
      expect(Math.abs(result.score - golden.bars[i].score)).toBeLessThanOrEqual(0.01);
      expect(result.components).toEqual(golden.bars[i].components);
    }
  });

  it('stays between -100 and +100 on every prefix', () => {
    for (let i = 0; i < bars.length; i++) {
      const { score } = computeConfluence(bars.slice(0, i + 1));
      expect(score).toBeGreaterThanOrEqual(-100);
      expect(score).toBeLessThanOrEqual(100);
    }
  });

  it('ignores a bar that has not closed', () => {
    const open: OhlcvBar = {
      openTime: '2026-11-12T03:45:00.000Z',
      open: 1,
      high: 1,
      low: 1,
      close: 1,
      volume: 9_999_999,
      isClosed: false,
    };
    expect(computeConfluence([...bars, open])).toEqual(computeConfluence(bars));
  });

  it('is neutral with no bars', () => {
    expect(computeConfluence([]).score).toBe(0);
  });
});
