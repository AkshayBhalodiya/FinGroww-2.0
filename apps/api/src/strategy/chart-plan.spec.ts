import { sessionLevels, tradePlan } from '@atp/types';

// IST clock times, written with their offset.
const bar = (day: string, time: string, high: number, low: number) => ({ openTime: `${day}T${time}:00+05:30`, high, low });

describe('chart session levels', () => {
  const bars = [
    bar('2026-12-30', '09:15', 120, 90),
    bar('2026-12-31', '09:15', 110, 100),
    bar('2026-12-31', '15:25', 115, 105),
    bar('2027-01-01', '09:15', 112, 108),
    bar('2027-01-01', '09:25', 118, 109),
    bar('2027-01-01', '09:30', 130, 111),
  ];

  it('gives the previous day\'s range and the first 15 minutes of the latest day', () => {
    expect(sessionLevels(bars)).toEqual({ prevDayHigh: 115, prevDayLow: 100, openingHigh: 118, openingLow: 108 });
  });

  it('leaves out what the bars cannot tell', () => {
    expect(sessionLevels(bars.slice(3))).toEqual({ prevDayHigh: null, prevDayLow: null, openingHigh: 118, openingLow: 108 });
    // Bars that start after 09:30 hold no opening range.
    expect(sessionLevels([bar('2027-01-01', '10:00', 118, 109)])).toEqual({ prevDayHigh: null, prevDayLow: null, openingHigh: null, openingLow: null });
    expect(sessionLevels([])).toEqual({ prevDayHigh: null, prevDayLow: null, openingHigh: null, openingLow: null });
  });
});

describe('chart trade plan', () => {
  it('sets targets at 1.5, 2.5 and 3.5 times the distance to the stop, on the other side of the entry', () => {
    expect(tradePlan(100, 96)).toEqual({ side: 'BUY', entry: 100, stop: 96, targets: [106, 110, 114] });
    expect(tradePlan(100, 104)).toEqual({ side: 'SELL', entry: 100, stop: 104, targets: [94, 90, 86] });
  });

  it('has no plan without a distance to the stop, or for a target at or below zero', () => {
    expect(tradePlan(100, 100)).toBeNull();
    expect(tradePlan(10, 14)).toBeNull();
  });
});
