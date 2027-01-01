import { afternoonBreakout, wallReversal, ZthBar } from './zth-modules';

const at = (hhmm: string) => new Date(`2026-12-30T${hhmm}:00+05:30`);
/** Five-minute bars from `start`, each opening at the previous close. */
const bars = (start: string, closes: number[]): ZthBar[] =>
  closes.map((close, i) => {
    const open = i === 0 ? close : closes[i - 1];
    return { time: new Date(at(start).getTime() + i * 5 * 60_000), open, high: Math.max(open, close), low: Math.min(open, close), close };
  });

describe('index desk setup modules', () => {
  describe('wallReversal', () => {
    const stretched = bars('10:00', [25000, 25080, 25150, 25120]);
    const when = at('10:20');

    it('buys a put when price far above max pain and VWAP turns down', () => {
      expect(wallReversal(stretched, { now: when, vwap: 25040, maxPain: 24950 })).toBe('PE');
    });

    it('buys a call when price far below max pain and VWAP turns up', () => {
      expect(wallReversal(bars('10:00', [25000, 24920, 24850, 24880]), { now: when, vwap: 24960, maxPain: 25050 })).toBe('CE');
    });

    it('waits while price is still moving away, is close to the wall, or has no wall', () => {
      expect(wallReversal(bars('10:00', [25000, 25080, 25120, 25150]), { now: when, vwap: 25040, maxPain: 24950 })).toBeNull();
      expect(wallReversal(stretched, { now: when, vwap: 25040, maxPain: 25100 })).toBeNull();
      expect(wallReversal(stretched, { now: when, vwap: 25040, maxPain: null })).toBeNull();
    });

    it('ignores the bar still forming', () => {
      expect(wallReversal(stretched, { now: at('10:17'), vwap: 25040, maxPain: 24950 })).toBeNull();
    });
  });

  describe('afternoonBreakout', () => {
    const flat = [25000, 25010, 25005, 25020, 25010, 25015, 25000, 25012, 25008, 25018, 25005, 25010];

    it('buys the side on which a tight hour is left, after 12:45', () => {
      expect(afternoonBreakout(bars('12:00', [...flat, 25060]), at('13:05'))).toBe('CE');
      expect(afternoonBreakout(bars('12:00', [...flat, 24960]), at('13:05'))).toBe('PE');
    });

    it('stays out inside the range, after a wide hour, before 12:45 and across sessions', () => {
      expect(afternoonBreakout(bars('12:00', [...flat, 25015]), at('13:05'))).toBeNull();
      expect(afternoonBreakout(bars('12:00', [...flat.slice(0, 11), 25200, 25260]), at('13:05'))).toBeNull();
      expect(afternoonBreakout(bars('10:00', [...flat, 25060]), at('11:05'))).toBeNull();
      expect(afternoonBreakout(bars('12:40', [25000, 25060]), at('13:05'))).toBeNull();
    });
  });
});
