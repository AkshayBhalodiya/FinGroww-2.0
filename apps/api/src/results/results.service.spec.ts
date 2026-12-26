import { ResultsService, verdictFor } from './results.service';

describe('ResultsService', () => {
  const svc = new ResultsService();
  const now = new Date('2026-12-24T05:00:00Z');

  it('splits upcoming (soonest first) and declared (latest first), upcoming listed first', () => {
    const list = svc.list(undefined, undefined, now);
    expect(list[0].status).toBe('UPCOMING');
    expect(list[0].symbol).toBe('TCS');
    expect(list[0].resultDate).toBe('2026-12-29');
    const declared = list.filter((r) => r.status === 'DECLARED');
    expect(declared.map((r) => r.symbol)).toEqual(['ITC', 'COALINDIA', 'NESTLEIND']);
    expect(declared.every((r) => r.revenueCr && r.verdict)).toBe(true);
    expect(list.filter((r) => r.status === 'UPCOMING').every((r) => r.revenueCr === undefined)).toBe(true);
  });

  it('filters by status and symbol', () => {
    expect(svc.list('declared', undefined, now)).toHaveLength(3);
    expect(svc.list(undefined, 'infy', now)).toHaveLength(1);
  });

  it('verdict thresholds', () => {
    expect(verdictFor(10, 8)).toBe('BEAT');
    expect(verdictFor(5, 8)).toBe('MISS');
    expect(verdictFor(8.5, 8)).toBe('INLINE');
  });
});
