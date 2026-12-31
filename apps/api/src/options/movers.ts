import { OptionChainSnapshotDto, OptionMoverDto, OptionMoversDto } from '@atp/types';

/** Biggest premium changes among traded index options. Modelled chains are left out: their moves are not real. */
export function pickMovers(chains: OptionChainSnapshotDto[], count = 5): OptionMoversDto {
  const all: OptionMoverDto[] = chains
    .filter((c) => c.source === 'NSE_LIVE_OPTION_CHAIN')
    .flatMap((c) =>
      c.strikes.flatMap((row) =>
        (['CE', 'PE'] as const).flatMap((type) => {
          const q = type === 'CE' ? row.ce : row.pe;
          // Under ₹1 a single tick reads as a huge percentage.
          if (!q?.volume || q.ltp < 1 || !q.changePercent) return [];
          const symbol = `${c.underlying}-${c.expiry.slice(0, 10).replace(/-/g, '')}-${row.strike}-${type}`;
          return [{ symbol, underlying: c.underlying, lastPrice: q.ltp, changePercent: q.changePercent }];
        }),
      ),
    );
  const ranked = all.sort((a, b) => b.changePercent - a.changePercent);
  return {
    gainers: ranked.filter((m) => m.changePercent > 0).slice(0, count),
    losers: ranked.filter((m) => m.changePercent < 0).reverse().slice(0, count),
  };
}
