import { PortfolioService } from './portfolio.service';
const PID = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const UID = 'bbbbbbbbbbbbbbbbbbbbbbbb';

type H = { symbol: string; sector: string; quantity: number; averageCost: number; currentPrice: number; previousClose?: number; priceUpdatedAt?: Date; save?: never };

function makeDoc(holdings: H[]) {
  return { _id: { toString: () => PID }, userId: { toString: () => UID }, name: 'Main', source: 'MANUAL_ENTRY', holdings: holdings.map((h, i) => ({ ...h, _id: { toString: () => `h${i}` } })), save: jest.fn() };
}
function build(doc: ReturnType<typeof makeDoc>, quotes: Record<string, { price: number; previousClose: number }>) {
  const model = { findById: jest.fn().mockResolvedValue(doc) };
  return new PortfolioService(model as never, { getQuotes: jest.fn().mockResolvedValue(quotes) } as never);
}

describe('PortfolioService', () => {
  it('scores concentrated portfolios lower than diversified ones', () => {
    expect(PortfolioService.scoreHealth(15, 25, 10)).toBe(10);
    expect(PortfolioService.scoreHealth(60, 80, 2)).toBeLessThan(4);
  });

  it('refresh updates prices, day return, invested and marks failures', async () => {
    const doc = makeDoc([
      { symbol: 'TCS', sector: 'IT', quantity: 10, averageCost: 4000, currentPrice: 4000 },
      { symbol: 'XYZ', sector: 'GENERAL', quantity: 5, averageCost: 100, currentPrice: 100 },
    ]);
    const svc = build(doc, { TCS: { price: 4100, previousClose: 4050 } });
    const before = await svc.getHoldings(UID, PID);
    expect(before.pricesStale).toBe(true);
    const res = await svc.refreshPrices(UID, PID);
    expect(res.updated).toEqual(['TCS']);
    expect(res.failed).toEqual(['XYZ']);
    expect(res.portfolio.dayReturn).toBe(500);
    expect(res.portfolio.totalInvested).toBe(40500);
    expect(doc.save).toHaveBeenCalled();
  });

  it('health returns score and label, and warns when prices are outdated', async () => {
    const doc = makeDoc([{ symbol: 'A', sector: 'IT', quantity: 1, averageCost: 100, currentPrice: 100 }]);
    const h = await build(doc, {}).getHealth(UID, PID);
    expect(h.score).toBeLessThan(7);
    expect(h.warnings.join(' ')).toMatch(/outdated/);
  });
});
