import { isLiveChain, OptionChainSnapshotDto, OptionMoverDto, OptionMoversDto } from '@atp/types';
import { contractSymbol, DEFAULT_VIX, dueForExpiryExit, expiryDates, modelPrice, Underlying } from '../paper-trading/derivatives';

/** Biggest premium changes among traded index options. Modelled chains are left out: their moves are not real. */
export function pickMovers(chains: OptionChainSnapshotDto[], count = 5): OptionMoversDto {
  const all: OptionMoverDto[] = chains
    .filter((c) => isLiveChain(c.source))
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
  return rank(all, count);
}

function rank(all: OptionMoverDto[], count: number): OptionMoversDto {
  const ranked = all.sort((a, b) => b.changePercent - a.changePercent);
  return {
    gainers: ranked.filter((m) => m.changePercent > 0).slice(0, count),
    losers: ranked.filter((m) => m.changePercent < 0).reverse().slice(0, count),
  };
}

export interface IndexQuote {
  underlying: Underlying;
  price: number;
  previousClose: number;
}

/**
 * Near-month index futures ranked by the day's move. There is no futures feed, so the price is the cost-of-carry
 * model price and the change is the index's own.
 */
export function pickFutureMovers(quotes: IndexQuote[], now: Date, count = 5): OptionMoversDto {
  const all = quotes.flatMap(({ underlying, price, previousClose }) => {
    if (!(previousClose > 0)) return [];
    const changePercent = Math.round((price / previousClose - 1) * 10000) / 100;
    if (!changePercent) return [];
    const contract = expiryDates(underlying, 'FUTURE', now)
      .map((expiry) => ({ kind: 'FUTURE' as const, underlying, expiry }))
      .find((c) => !dueForExpiryExit(c, now))!;
    return [{ symbol: contractSymbol(contract), underlying, lastPrice: modelPrice(contract, price, DEFAULT_VIX, now), changePercent }];
  });
  return rank(all, count);
}
