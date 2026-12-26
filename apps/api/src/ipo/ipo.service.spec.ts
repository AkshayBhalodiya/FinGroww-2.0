import { IpoService } from './ipo.service';

describe('IpoService', () => {
  const svc = new IpoService();
  const now = new Date('2026-12-23T10:00:00Z');

  it('derives status from dates and orders OPEN first', () => {
    const list = svc.list(now);
    expect(list[0].status).toBe('OPEN');
    expect(list.find((i) => i.id === 'greenvolt')!.status).toBe('UPCOMING');
    expect(list.find((i) => i.id === 'medilab')!.status).toBe('CLOSED');
    expect(list.find((i) => i.id === 'sagar-defence')!.openDate).toBe('2026-12-22');
    expect(list.find((i) => i.id === 'sagar-defence')!.closeDate).toBe('2026-12-24');
  });

  it('computes min investment and hides subscription for upcoming', () => {
    const g = svc.list(now).find((i) => i.id === 'greenvolt')!;
    expect(g.minInvestment).toBe(47 * 315);
    expect(g.subscriptionTimes).toBeUndefined();
  });

  it('404s unknown id', () => {
    expect(() => svc.get('nope')).toThrow();
  });
});
