import { MutualFundsService } from './mutual-funds.service';
import { FUNDS, scoreFund } from './fund-catalog';

describe('MutualFundsService', () => {
  it('flags high expense, small AUM, lagging returns and new managers', () => {
    const r = scoreFund({ ...FUNDS[0], expenseRatio: 2, aumCr: 100, return3y: 5, categoryReturn3y: 15, managerTenureYears: 0.5 });
    expect(r.redFlags).toHaveLength(4);
    expect(r.score).toBeLessThan(4);
  });

  it('good fund scores high with no flags', () => {
    const f = FUNDS.find((x) => x.schemeCode === 'PPFAS-FC-DG')!;
    expect(f.redFlags).toEqual([]);
    expect(f.score).toBeGreaterThanOrEqual(8);
  });

  it('builds portfolio totals, weighted score and aggregated flags; ignores unknown codes', () => {
    const p = MutualFundsService.buildPortfolio([
      { id: '1', schemeCode: 'PPFAS-FC-DG', units: 100, avgNav: 70 },
      { id: '2', schemeCode: 'NEWCO-SM-RG', units: 100, avgNav: 10 },
      { id: '3', schemeCode: 'GONE', units: 1, avgNav: 1 },
    ]);
    expect(p.holdings).toHaveLength(2);
    expect(p.invested).toBe(8000);
    expect(p.currentValue).toBeCloseTo(100 * 83.9 + 100 * 12.3, 1);
    expect(p.redFlags.every((f) => f.schemeCode === 'NEWCO-SM-RG')).toBe(true);
    expect(p.redFlags.length).toBeGreaterThan(0);
    expect(p.score).toBeGreaterThan(0);
    expect(p.score).toBeLessThan(10);
  });
});
