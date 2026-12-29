import { getNseMarketSession, setStoredHolidays } from './nse-market-hours';

describe('holidays stored in the database', () => {
  afterEach(() => setStoredHolidays([]));

  // Wednesday 2026-07-15, 11:00 IST: an ordinary trading day in the built-in list.
  const now = new Date('2026-07-15T05:30:00Z');

  it('closes the market for every caller', () => {
    expect(getNseMarketSession(now).open).toBe(true);
    setStoredHolidays(['2026-07-15']);
    expect(getNseMarketSession(now)).toMatchObject({ open: false, sessionLabel: 'HOLIDAY' });
  });
});
