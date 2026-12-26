import { sessionStatus } from './session-calendar';

// IST is UTC+05:30 with no DST: 10:00 IST = 04:30Z.
const ist = (iso: string) => new Date(iso);

describe('sessionStatus', () => {
  const holidays = new Set(['2026-11-03']);

  it('Saturday 10:00 IST is WEEKEND', () => {
    // 2026-11-07 is a Saturday
    expect(sessionStatus(ist('2026-11-07T04:30:00.000Z'), new Set())).toEqual({
      open: false,
      entryAllowed: false,
      reason: 'WEEKEND',
    });
  });

  it('weekday 15:20 IST is open but entries are not allowed', () => {
    // 2026-11-02 is a Monday; 15:20 IST = 09:50Z
    const s = sessionStatus(ist('2026-11-02T09:50:00.000Z'), holidays);
    expect(s.open).toBe(true);
    expect(s.entryAllowed).toBe(false);
    expect(s.reason).toBe('OUTSIDE_SESSION');
  });

  it('15:15 IST is the last moment for an entry check', () => {
    // 15:14 IST = 09:44Z allowed; 15:15 IST = 09:45Z not allowed
    expect(sessionStatus(ist('2026-11-02T09:44:00.000Z'), holidays).entryAllowed).toBe(true);
    expect(sessionStatus(ist('2026-11-02T09:45:00.000Z'), holidays).entryAllowed).toBe(false);
  });

  it('weekday in the holiday set is MARKET_HOLIDAY (Review Focus 5)', () => {
    // 2026-11-03 is a Tuesday, 10:00 IST
    expect(sessionStatus(ist('2026-11-03T04:30:00.000Z'), holidays)).toEqual({
      open: false,
      entryAllowed: false,
      reason: 'MARKET_HOLIDAY',
    });
  });

  it('empty holiday list on a weekday in session is open with HOLIDAY_LIST_EMPTY', () => {
    const s = sessionStatus(ist('2026-11-02T04:30:00.000Z'), new Set());
    expect(s).toEqual({ open: true, entryAllowed: true, reason: 'HOLIDAY_LIST_EMPTY' });
  });

  it('Sunday 23:30 UTC is Monday 05:00 IST: OUTSIDE_SESSION', () => {
    // 2026-11-08 is a Sunday; 23:30Z Sunday = 05:00 IST Monday 2026-11-09
    expect(sessionStatus(ist('2026-11-08T23:30:00.000Z'), new Set())).toEqual({
      open: false,
      entryAllowed: false,
      reason: 'OUTSIDE_SESSION',
    });
  });
});
