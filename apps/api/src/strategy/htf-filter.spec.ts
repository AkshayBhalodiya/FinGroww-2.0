import { OhlcvBar } from './indicators';
import { htfAlignment } from './htf-filter';

function series(count: number, step: number, start = 1000): OhlcvBar[] {
  return Array.from({ length: count }, (_, i) => {
    const close = start + i * step;
    return {
      openTime: new Date(Date.UTC(2026, 10, 2) + i * 3_600_000).toISOString(),
      open: close,
      high: close + 1,
      low: close - 1,
      close,
      volume: 100,
    };
  });
}

describe('htfAlignment', () => {
  it('does not guess with fewer than 50 closed bars', () => {
    expect(htfAlignment(series(49, 1), 'LONG')).toMatchObject({
      aligned: false,
      reason: 'INSUFFICIENT_HISTORY',
    });
  });

  it('does not count the open bar towards the 50', () => {
    const bars = series(50, 1);
    bars[49].isClosed = false;
    expect(htfAlignment(bars, 'LONG').reason).toBe('INSUFFICIENT_HISTORY');
  });

  it('ignores an open bar that would break the trend', () => {
    const bars = series(60, 1);
    const open = { ...bars[59], openTime: '2026-11-05T00:00:00.000Z', close: 1, isClosed: false };
    expect(htfAlignment([...bars, open], 'LONG')).toEqual(htfAlignment(bars, 'LONG'));
    expect(htfAlignment([...bars, open], 'LONG').aligned).toBe(true);
  });

  it('aligns an uptrend with LONG only', () => {
    expect(htfAlignment(series(60, 1), 'LONG').aligned).toBe(true);
    expect(htfAlignment(series(60, 1), 'SHORT').aligned).toBe(false);
  });

  it('aligns a downtrend with SHORT only', () => {
    expect(htfAlignment(series(60, -1), 'SHORT').aligned).toBe(true);
    expect(htfAlignment(series(60, -1), 'LONG').aligned).toBe(false);
  });
});
