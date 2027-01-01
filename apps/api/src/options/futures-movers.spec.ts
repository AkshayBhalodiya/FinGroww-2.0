import { pickFutureMovers } from './movers';

const NOW = new Date('2027-01-01T11:00:00+05:30');

describe('pickFutureMovers', () => {
  it('ranks the near-month index futures by the index day change', () => {
    const movers = pickFutureMovers(
      [
        { underlying: 'NIFTY', price: 25250, previousClose: 25000 },
        { underlying: 'BANKNIFTY', price: 52020, previousClose: 51000 },
        { underlying: 'FINNIFTY', price: 24750, previousClose: 25000 },
      ],
      NOW,
    );
    expect(movers.gainers.map((m) => [m.underlying, m.changePercent])).toEqual([['BANKNIFTY', 2], ['NIFTY', 1]]);
    expect(movers.losers.map((m) => [m.underlying, m.changePercent])).toEqual([['FINNIFTY', -1]]);
  });

  it('prices the near-month future above the index by the cost of carry', () => {
    const [nifty] = pickFutureMovers([{ underlying: 'NIFTY', price: 25250, previousClose: 25000 }], NOW).gainers;
    expect(nifty.symbol).toBe('NIFTY-20270125-FUT') // 26 January is a holiday;
    expect(nifty.lastPrice).toBeGreaterThan(25250);
    expect(nifty.lastPrice).toBeLessThan(25400);
  });

  it('moves to the next month once the expiring future is closed', () => {
    const afterExit = new Date('2027-01-26T15:20:00+05:30');
    const [nifty] = pickFutureMovers([{ underlying: 'NIFTY', price: 25250, previousClose: 25000 }], afterExit).gainers;
    expect(nifty.symbol.startsWith('NIFTY-202702')).toBe(true);
  });

  it('leaves out an index without a previous close or with no change', () => {
    const movers = pickFutureMovers(
      [
        { underlying: 'NIFTY', price: 25000, previousClose: 25000 },
        { underlying: 'BANKNIFTY', price: 52000, previousClose: 0 },
      ],
      NOW,
    );
    expect(movers).toEqual({ gainers: [], losers: [] });
  });
});
