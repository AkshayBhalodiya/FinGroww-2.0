import { OptionChainSnapshotDto } from '@atp/types';
import { pickMovers } from './movers';

const leg = (changePercent: number, volume = 100, ltp = 50) => ({ ltp, changePercent, volume }) as never;
const chain = (strikes: OptionChainSnapshotDto['strikes'], source = 'NSE_LIVE_OPTION_CHAIN') =>
  ({ underlying: 'NIFTY', expiry: '2027-01-05', source, strikes }) as OptionChainSnapshotDto;

describe('pickMovers', () => {
  it('ranks traded contracts by their price change, both ways', () => {
    const { gainers, losers } = pickMovers([
      chain([
        { strike: 25000, ce: leg(12), pe: leg(-30) },
        { strike: 25100, ce: leg(40), pe: leg(-5) },
      ]),
    ]);

    expect(gainers.map((m) => [m.symbol, m.changePercent])).toEqual([
      ['NIFTY-20270105-25100-CE', 40],
      ['NIFTY-20270105-25000-CE', 12],
    ]);
    expect(losers.map((m) => m.symbol)).toEqual(['NIFTY-20270105-25000-PE', 'NIFTY-20270105-25100-PE']);
  });

  it('ignores untraded and near-worthless contracts, and modelled chains', () => {
    const quiet = chain([{ strike: 25000, ce: leg(900, 0), pe: leg(-99, 500, 0.05) }]);
    const modelled = chain([{ strike: 25000, ce: leg(20) }], 'YAHOO_SPOT_VIX_BS');

    expect(pickMovers([quiet, modelled])).toEqual({ gainers: [], losers: [] });
  });
});
