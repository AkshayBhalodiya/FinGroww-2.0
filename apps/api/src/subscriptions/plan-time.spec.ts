import { planTimeLeft } from '@atp/types';

describe('time left on a plan', () => {
  const now = new Date('2027-01-02T10:00:00Z');

  it('counts whole days and hours left, and how much of the period has gone', () => {
    expect(planTimeLeft('2027-01-17T13:30:00Z', 'MONTHLY', now)).toEqual({ days: 15, hours: 3, usedPct: 50 });
    expect(planTimeLeft('2028-01-02T10:00:00Z', 'ANNUAL', now)).toEqual({ days: 365, hours: 0, usedPct: 0 });
  });

  it('shows nothing left once the period is over', () => {
    expect(planTimeLeft('2027-01-01T10:00:00Z', 'MONTHLY', now)).toEqual({ days: 0, hours: 0, usedPct: 100 });
  });

  it('says nothing about a plan with no end date', () => {
    expect(planTimeLeft(undefined, 'MONTHLY', now)).toBeNull();
  });
});
