import { fibRetracements, trendPoints } from '@atp/types';

describe('fibRetracements', () => {
  it('measures back from the end of the move towards its start', () => {
    const levels = fibRetracements(100, 200);

    expect(levels.map((l) => [l.ratio, l.price])).toEqual([
      [0, 200], [0.236, 176.4], [0.382, 161.8], [0.5, 150], [0.618, 138.2], [0.786, 121.4], [1, 100],
    ]);
  });

  it('works for a falling move', () => {
    expect(fibRetracements(200, 100).find((l) => l.ratio === 0.618)?.price).toBe(161.8);
  });
});

describe('trendPoints', () => {
  const bars = [1000, 1300, 1600, 1900];

  it('moves each end to the bar holding its time, oldest first', () => {
    expect(trendPoints({ time: 1900, price: 20 }, { time: 1450, price: 10 }, bars)).toEqual([
      { time: 1300, price: 10 }, { time: 1900, price: 20 },
    ]);
  });

  it('draws nothing when an end is older than the bars or both fall in one bar', () => {
    expect(trendPoints({ time: 900, price: 1 }, { time: 1600, price: 2 }, bars)).toBeNull();
    expect(trendPoints({ time: 1310, price: 1 }, { time: 1590, price: 2 }, bars)).toBeNull();
  });

  it('draws nothing when an end is newer than the last bar can hold', () => {
    expect(trendPoints({ time: 1000, price: 1 }, { time: 5000, price: 2 }, bars)).toBeNull();
  });
});
