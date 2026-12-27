import { getNseMarketSession } from './nse-market-hours';

describe('NSE Market Hours & Holiday Guard', () => {
  it('marks weekday 10:30 IST as LIVE_MARKET (open: true)', () => {
    // 2026-12-28 is Monday; 10:30 IST = 05:00 UTC
    const res = getNseMarketSession(new Date('2026-12-28T05:00:00.000Z'));
    expect(res.open).toBe(true);
    expect(res.sessionLabel).toBe('LIVE_MARKET');
  });

  it('marks Sunday as WEEKEND (open: false)', () => {
    // 2026-12-27 is Sunday
    const res = getNseMarketSession(new Date('2026-12-27T06:00:00.000Z'));
    expect(res.open).toBe(false);
    expect(res.sessionLabel).toBe('WEEKEND');
  });

  it('marks NSE holiday (2026-12-25 Christmas, Friday) as HOLIDAY (open: false)', () => {
    const res = getNseMarketSession(new Date('2026-12-25T05:30:00.000Z'));
    expect(res.open).toBe(false);
    expect(res.sessionLabel).toBe('HOLIDAY');
  });

  it('marks weekday after 15:30 IST and before 09:15 IST as AFTER_HOURS (open: false)', () => {
    // 2026-12-28 16:00 IST = 10:30 UTC
    const after = getNseMarketSession(new Date('2026-12-28T10:30:00.000Z'));
    expect(after.open).toBe(false);
    expect(after.sessionLabel).toBe('AFTER_HOURS');

    // 2026-12-28 08:45 IST = 03:15 UTC
    const pre = getNseMarketSession(new Date('2026-12-28T03:15:00.000Z'));
    expect(pre.open).toBe(false);
    expect(pre.sessionLabel).toBe('AFTER_HOURS');
  });
});
