import { newMatches, scannerAlertDue } from './scanner-alerts';

/** 2026-12-28 is a Monday. */
const ist = (time: string, date = '2026-12-28') => new Date(`${date}T${time}:00+05:30`);

describe('scanner alerts', () => {
  it('runs once after the close on trading days, when the daily bar is complete', () => {
    expect(scannerAlertDue(ist('15:59'))).toBe(false);
    expect(scannerAlertDue(ist('16:00'))).toBe(true);
    expect(scannerAlertDue(ist('17:00'), '2026-12-28')).toBe(false);
    expect(scannerAlertDue(ist('17:00', '2026-12-27'))).toBe(false); // Sunday
  });

  it('reports only symbols that were not matching at the previous check', () => {
    expect(newMatches(['TCS'], ['TCS', 'INFY'])).toEqual(['INFY']);
    expect(newMatches([], [])).toEqual([]);
  });
});
