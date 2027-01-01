import { chainLotSize, buildStrategy, OptionStrikeRow } from '@atp/types';

const rows: OptionStrikeRow[] = [-4, -3, -2, -1, 0, 1, 2, 3, 4].map((i) => ({
  strike: 100 + i * 10,
  ce: { ltp: 20 - i } as OptionStrikeRow['ce'],
  pe: { ltp: 20 + i } as OptionStrikeRow['pe'],
}));

describe('buildStrategy', () => {
  it('places legs around the strike nearest to spot, priced from the chain', () => {
    expect(buildStrategy('IRON_CONDOR', rows, 102, 65, 2)).toEqual([
      { optionType: 'CE', side: 'SELL', strike: 120, premium: 18, lots: 2, lotSize: 65 },
      { optionType: 'CE', side: 'BUY', strike: 140, premium: 16, lots: 2, lotSize: 65 },
      { optionType: 'PE', side: 'SELL', strike: 80, premium: 18, lots: 2, lotSize: 65 },
      { optionType: 'PE', side: 'BUY', strike: 60, premium: 16, lots: 2, lotSize: 65 },
    ]);
  });

  it('returns null rather than inventing a price when a strike or premium is missing', () => {
    expect(buildStrategy('IRON_CONDOR', rows.slice(2, 7), 100, 65, 1)).toBeNull();
    expect(buildStrategy('LONG_CALL', [{ strike: 100 }], 100, 65, 1)).toBeNull();
    expect(buildStrategy('LONG_CALL', [], 100, 65, 1)).toBeNull();
  });
});

describe('chainLotSize', () => {
  it.each([
    ['the lot the chain reports', 'RELIANCE', 500, 500],
    ['the FINNIFTY lot when the chain reports none', 'FINNIFTY', undefined, 60],
    ['the MIDCPNIFTY lot when the chain reports only 1', 'MIDCPNIFTY', 1, 120],
    ['one unit for a symbol with no known lot', 'SOMESTOCK', undefined, 1],
  ])('uses %s', (_label, underlying, lotSize, expected) => {
    expect(chainLotSize({ underlying, lotSize })).toBe(expected);
  });
});
