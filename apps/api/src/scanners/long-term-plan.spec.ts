import { futureValue, planPortfolio } from '@atp/types';

const pick = (symbol: string, score: number, lastPrice: number, capBand: 'LARGE' | 'MID' | 'SMALL' | null = 'LARGE') => ({ symbol, score, lastPrice, capBand, nifty50: false });
const picks = [pick('SMALLCO', 90, 100, 'SMALL'), pick('BIG', 80, 300), pick('MIDCO', 70, 250, 'MID'), pick('DEAR', 60, 60_000), pick('NEXT', 50, 1_000)];

describe('long-term portfolio plan', () => {
  it('splits the money over the best scored stocks in whole shares, and moves past one too dear to buy', () => {
    const plan = planPortfolio(picks, { capital: 100_000, maxPct: 25, style: 'GROWTH' });
    expect(plan.rows.map((r) => [r.symbol, r.quantity, r.amount])).toEqual([
      ['SMALLCO', 250, 25_000],
      ['BIG', 83, 24_900],
      ['MIDCO', 100, 25_000],
      ['NEXT', 25, 25_000],
    ]);
    expect(plan.invested).toBe(99_900);
    expect(plan.left).toBe(100);
  });

  it('keeps to large companies when conservative, and to large and mid when balanced', () => {
    const symbols = (style: 'CONSERVATIVE' | 'BALANCED') => planPortfolio(picks, { capital: 100_000, maxPct: 25, style }).rows.map((r) => r.symbol);
    expect(symbols('CONSERVATIVE')).toEqual(['BIG', 'NEXT']);
    expect(symbols('BALANCED')).toEqual(['BIG', 'MIDCO', 'NEXT']);
    // A NIFTY 50 name counts as large when its size is unknown.
    expect(planPortfolio([{ ...pick('N', 10, 100, null), nifty50: true }], { capital: 1_000, maxPct: 100, style: 'CONSERVATIVE' }).rows).toHaveLength(1);
  });

  it('is empty without money or a share per stock', () => {
    expect(planPortfolio(picks, { capital: 0, maxPct: 10, style: 'GROWTH' })).toEqual({ rows: [], invested: 0, left: 0 });
    expect(planPortfolio(picks, { capital: 1_000, maxPct: 0, style: 'GROWTH' }).rows).toEqual([]);
  });
});

describe('future value at an assumed rate', () => {
  it('compounds a one-time amount yearly by month and adds each monthly amount at its start', () => {
    expect(futureValue({ monthly: 1_000, lumpsum: 0, years: 1, rate: 0 })).toBe(12_000);
    expect(futureValue({ monthly: 0, lumpsum: 100_000, years: 1, rate: 12 })).toBe(112_682.5);
    expect(futureValue({ monthly: 1_000, lumpsum: 0, years: 1, rate: 12 })).toBe(12_809.33);
  });
});
