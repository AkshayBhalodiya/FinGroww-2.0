import { ComeBackBar, evaluateComeBack } from './comeback';

/** One 5-minute bar; `at` is IST clock time, high/low default to the close. */
const bar = (date: string, at: string, close: number, high = close, low = close): ComeBackBar => ({
  time: new Date(`${date}T${at}:00+05:30`),
  open: close,
  high,
  low,
  close,
});

const at = (date: string, clock: string) => new Date(`${date}T${clock}:00+05:30`);

/** Opening range 25000-25040 on 14 Dec 2026, then the closes given, five minutes apart from 09:30. */
function today(closes: number[]): ComeBackBar[] {
  const opening = [bar('2026-12-14', '09:15', 25010, 25040, 25000), bar('2026-12-14', '09:20', 25020), bar('2026-12-14', '09:25', 25030)];
  const rest = closes.map((close, i) => {
    const minutes = 9 * 60 + 30 + i * 5;
    return bar('2026-12-14', `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`, close);
  });
  return [...opening, ...rest];
}

const earlier = [
  bar('2026-12-10', '09:15', 25100, 25300, 24900),
  bar('2026-12-11', '09:15', 25050, 25100, 24950),
];

describe('evaluateComeBack', () => {
  it('takes the five-day levels from earlier sessions only, so today can break them', () => {
    const result = evaluateComeBack([...earlier, ...today([25150, 25320])], { now: at('2026-12-14', '09:41'), minRange: 50 });

    expect(result.levels).toMatchObject({ orbHigh: 25040, orbLow: 25000, prevDayHigh: 25100, fiveDayHigh: 25300, dayHigh: 25320 });
    expect(result.signals.orb).toEqual({ side: 'CE', tier: 'A' });
  });

  it('grades a breakout by the highest level it clears', () => {
    const tier = (close: number) => evaluateComeBack([...earlier, ...today([close])], { now: at('2026-12-14', '09:36'), minRange: 50 }).signals.orb;

    expect(tier(25060)).toEqual({ side: 'CE', tier: 'C' });
    expect(tier(25200)).toEqual({ side: 'CE', tier: 'B' });
    expect(tier(24920)).toEqual({ side: 'PE', tier: 'B' });
    expect(tier(25030)).toBeNull();
  });

  it('ignores a bar that has not closed yet', () => {
    const result = evaluateComeBack([...earlier, ...today([25030, 25200])], { now: at('2026-12-14', '09:37'), minRange: 50 });

    expect(result.signals.orb).toBeNull();
    expect(result.barTime).toBe(at('2026-12-14', '09:30').toISOString());
  });

  it('signals a range move only when the last bars trend the same way', () => {
    const trending = evaluateComeBack(today([25040, 25060, 25080, 25100, 25120, 25140, 25160]), { now: at('2026-12-14', '10:06'), minRange: 50 });
    expect(trending.signals.range).toEqual({ side: 'CE' });
    expect(trending.sideways).toBe(false);

    const choppy = evaluateComeBack(today([25090, 25040, 25095, 25045, 25098, 25050, 25099]), { now: at('2026-12-14', '10:06'), minRange: 50 });
    expect(choppy.sideways).toBe(true);
    expect(choppy.signals.range).toBeNull();

    const narrow = evaluateComeBack(today([25032, 25033, 25034, 25035, 25036, 25037, 25038]), { now: at('2026-12-14', '10:06'), minRange: 50 });
    expect(narrow.signals.range).toBeNull();
  });

  it('gives no live signal after the entry cutoff or for an older session', () => {
    const bars = [...earlier, ...today([25320])];

    expect(evaluateComeBack(bars, { now: at('2026-12-14', '14:31'), minRange: 50 }).signals).toEqual({ orb: null, range: null });
    expect(evaluateComeBack(bars, { now: at('2026-12-15', '09:00'), minRange: 50 }).signals).toEqual({ orb: null, range: null });
  });

  it('logs every closed bar of the session after the opening range', () => {
    const result = evaluateComeBack([...earlier, ...today([25030, 25200])], { now: at('2026-12-14', '18:00'), minRange: 50 });

    expect(result.log.map((entry) => entry.orb)).toEqual([null, 'CE']);
    expect(result.sessionDate).toBe('2026-12-14');
  });

  it('returns nothing usable without bars', () => {
    const result = evaluateComeBack([], { now: at('2026-12-14', '10:00'), minRange: 50 });

    expect(result).toMatchObject({ sessionDate: null, levels: null, barTime: null, log: [], signals: { orb: null, range: null } });
  });
});
