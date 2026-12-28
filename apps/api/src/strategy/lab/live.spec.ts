import { OhlcvBar } from '../indicators';
import { closedBars, lastSessionClose, latestSignal, marketFilter, ruleExitDue } from './live';
import { LabStrategy } from './strategies';

const DAY = 86_400_000;
const at = (i: number) => new Date(Date.UTC(2026, 0, 5, 3, 45) + i * DAY);
const bar = (i: number, close: number): OhlcvBar => ({ openTime: at(i).toISOString(), open: close, high: close, low: close, close, volume: 1, isClosed: true });

const belowHundred: LabStrategy = {
  id: 'T', name: 'T', horizon: 'SWING', interval: '1d', rules: '', maxHold: 5, warmup: 1,
  prepare: (bars) => ({ signal: (i) => ({ stop: bars[i].close - 10 }), exit: (i) => bars[i].close < 100 }),
};

describe('lab live rules', () => {
  it('drops the day that is still trading and keeps it after the close', () => {
    const candles = [0, 1].map((i) => ({ time: at(i), open: 1, high: 1, low: 1, close: 1, volume: 1 }));
    expect(closedBars(candles, '1d', new Date(at(1).getTime() + 3_600_000))).toHaveLength(1);
    expect(closedBars(candles, '1d', new Date(at(1).getTime() + 7 * 3_600_000))).toHaveLength(2);
  });

  it('signals from the last bar with its date', () => {
    expect(latestSignal(belowHundred, [bar(0, 100), bar(1, 120)])).toEqual({ close: 120, stop: 110, barDate: '2026-01-06' });
    expect(latestSignal(belowHundred, [bar(0, 100)])).toBeNull();
  });

  it('finds the last finished session across a weekend', () => {
    const weekday = (t: Date) => t.getUTCDay() !== 0 && t.getUTCDay() !== 6;
    // Monday 2026-01-12 morning: the latest close is Friday's.
    expect(lastSessionClose(new Date('2026-01-12T04:00:00Z'), weekday)?.toISOString()).toBe('2026-01-09T10:30:00.000Z');
    expect(lastSessionClose(new Date('2026-01-12T11:00:00Z'), weekday)?.toISOString()).toBe('2026-01-12T10:30:00.000Z');
  });

  it('exits on the rule only for bars since entry', () => {
    expect(ruleExitDue(belowHundred, [bar(0, 90), bar(1, 120)], at(1))).toBe(false);
    expect(ruleExitDue(belowHundred, [bar(0, 120), bar(1, 120), bar(2, 90)], at(1))).toBe(true);
  });

  it('exits after the maximum holding period', () => {
    expect(ruleExitDue(belowHundred, [0, 1, 2, 3, 4].map((i) => bar(i, 120)), at(0))).toBe(true);
  });

  it('allows buys only while the index was above its 200-day average the day before', () => {
    const rising = Array.from({ length: 201 }, (_, i) => bar(i, 100 + i));
    const allow = marketFilter(rising);
    expect(allow(at(201).getTime())).toBe(true);
    expect(allow(at(199).getTime())).toBe(false);
  });
});
