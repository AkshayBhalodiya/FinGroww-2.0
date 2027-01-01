import { barAt, fibRetracements, measureMove, trendPoints } from '@atp/types';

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

describe('barAt', () => {
  it('finds the bar holding a time, and nothing outside the bars', () => {
    const bars = [1000, 1300, 1600];

    expect([barAt(1450, bars), barAt(1600, bars), barAt(1899, bars)]).toEqual([1300, 1600, 1600]);
    expect([barAt(999, bars), barAt(1900, bars), barAt(5, [1000])]).toEqual([null, null, null]);
  });
});

describe('measureMove', () => {
  const bars = [1000, 1300, 1600, 1900];

  it('gives the change, percent and bars from the first point to the second, in the order clicked', () => {
    expect(measureMove({ time: 1000, price: 200 }, { time: 1900, price: 250 }, bars)).toEqual({ change: 50, percent: 25, bars: 3 });
    expect(measureMove({ time: 1900, price: 250 }, { time: 1300, price: 200 }, bars)).toEqual({ change: -50, percent: -20, bars: 2 });
  });

  it('gives nothing when an end is off the chart, or both fall in one bar', () => {
    expect(measureMove({ time: 900, price: 1 }, { time: 1600, price: 2 }, bars)).toBeNull();
    expect(measureMove({ time: 1310, price: 1 }, { time: 1590, price: 2 }, bars)).toBeNull();
  });
});
