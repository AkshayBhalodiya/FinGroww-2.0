import { daysToExpiry, parseFutureSymbol, contractStats, dayRange, parseOptionSymbol } from '@atp/types';

const leg = { ltp: 127.7, bid: 125.7, ask: 125.9, oi: 15_000_000, changeInOi: 8_300_000, volume: 298_000_000, iv: 10.31, greeks: { delta: 0.5464, gamma: 0.001, theta: -12, vega: 8, source: 'x', calculatedAt: '' } };
const chain = { underlying: 'NIFTY', spotPrice: 25310.65, expiry: '2027-01-05', source: 'NSE_LIVE_OPTION_CHAIN', strikes: [{ strike: 25300, ce: leg }] } as never;
const contract = { underlying: 'NIFTY', expiry: '2027-01-05', strike: 25300, type: 'CE' as const };

describe('parseOptionSymbol', () => {
  it('reads an option symbol', () => {
    expect(parseOptionSymbol('NIFTY-20270105-25300-CE')).toEqual(contract);
  });

  it.each(['NIFTY-20270125-FUT', 'RELIANCE', ''])('gives nothing for %s', (symbol) => {
    expect(parseOptionSymbol(symbol)).toBeNull();
  });
});

describe('contractStats', () => {
  it("takes the contract's own leg and the spot from its chain", () => {
    expect(contractStats(chain, contract)).toEqual({ spot: 25310.65, leg });
  });

  it.each([
    ['another expiry', { ...contract, expiry: '2027-01-12' }],
    ['another underlying', { ...contract, underlying: 'BANKNIFTY' }],
    ['a strike the chain lacks', { ...contract, strike: 26000 }],
    ['a side with no quote', { ...contract, type: 'PE' as const }],
  ])('gives nothing for %s', (_, other) => {
    expect(contractStats(chain, other)).toBeNull();
  });

  it('gives nothing from a modelled chain', () => {
    expect(contractStats({ ...(chain as object), source: 'YAHOO_SPOT_VIX_BS' } as never, contract)).toBeNull();
  });
});

describe('dayRange', () => {
  it('spans the highs and lows of the bars', () => {
    expect(dayRange([{ high: 120, low: 80 }, { high: 142, low: 62.6 }])).toEqual({ high: 142, low: 62.6 });
  });

  it('is unknown without bars', () => {
    expect(dayRange([])).toBeNull();
  });
});

describe('future contract', () => {
  it('splits a future symbol into its parts', () => {
    expect(parseFutureSymbol('NIFTY-20270125-FUT')).toEqual({ underlying: 'NIFTY', expiry: '2027-01-25' });
  });

  it.each(['NIFTY-20270105-25300-CE', 'RELIANCE', ''])('gives nothing for %s', (symbol) => {
    expect(parseFutureSymbol(symbol)).toBeNull();
  });

  it('counts the days left from the IST date', () => {
    // 20:00 UTC on 1 January is already 2 January in India.
    expect(daysToExpiry('2027-01-05', new Date('2027-01-01T20:00:00Z'))).toBe(3);
    expect(daysToExpiry('2027-01-05', new Date('2027-01-06T10:00:00+05:30'))).toBe(0);
  });
});
