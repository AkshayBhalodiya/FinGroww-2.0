import { DataFreshness } from '@atp/types';
import { buildPriorities, computeMood } from './home.service';

const idx = (changePercent: number) => ({ symbol: 'NIFTY', name: 'NIFTY 50', lastPrice: 100, change: changePercent, changePercent, freshness: DataFreshness.LIVE, source: 's', timestamp: '' });
const ov = (chg: number, adv: number, dec: number) => ({ indices: [idx(chg)], breadth: { advances: adv, declines: dec, unchanged: 0 }, gainers: [], losers: [], freshness: DataFreshness.LIVE, source: 's', timestamp: '' });

describe('computeMood', () => {
  it('classifies bullish, bearish, sideways and unknown', () => {
    expect(computeMood(ov(0.8, 5, 1)).mood).toBe('BULLISH');
    expect(computeMood(ov(-0.8, 1, 5)).mood).toBe('BEARISH');
    expect(computeMood(ov(0.1, 3, 3)).mood).toBe('SIDEWAYS');
    expect(computeMood(ov(0.8, 1, 5)).mood).toBe('SIDEWAYS');
    expect(computeMood(null).mood).toBe('UNKNOWN');
    expect(computeMood({ ...ov(0, 1, 1), indices: [] }).mood).toBe('UNKNOWN');
  });
});

describe('buildPriorities', () => {
  const base = {
    portfolios: [] as never[],
    mf: { holdings: [], redFlags: [], score: 0 } as never,
    ipos: [],
    upcomingResults: [],
    courses: [],
  };
  it('empty user is asked to add holdings and funds', () => {
    const p = buildPriorities(base);
    expect(p.map((x) => x.id)).toEqual(['add-holdings', 'add-funds']);
    expect(p.every((x) => !x.done)).toBe(true);
  });
  it('stale prices, red flags, open IPO, held-stock result and academy progress', () => {
    const p = buildPriorities({
      portfolios: [{ holdings: [{ symbol: 'INFY' }], pricesStale: true }] as never,
      mf: { holdings: [{}], redFlags: [{}, {}], score: 6 } as never,
      ipos: [{ status: 'OPEN', closeDate: '2026-12-25' }, { status: 'CLOSED', closeDate: '2026-12-01' }] as never,
      upcomingResults: [{ symbol: 'TCS', resultDate: '2026-12-29' }, { symbol: 'INFY', resultDate: '2027-01-01' }] as never,
      courses: [{ totalLessons: 3, completedLessons: 3 }, { totalLessons: 3, completedLessons: 1 }] as never,
    });
    const byId = Object.fromEntries(p.map((x) => [x.id, x]));
    expect(byId['refresh-portfolio'].done).toBe(false);
    expect(byId['mf-flags'].title).toMatch(/2 red flags/);
    expect(byId['ipo-open'].title).toBe('1 IPO open now');
    expect(byId['results-soon'].title).toBe('INFY reports on 2027-01-01');
    expect(byId['academy'].detail).toBe('4/6 lessons done.');
  });
});
