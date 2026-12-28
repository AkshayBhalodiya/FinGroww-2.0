import { LabPortfolioDto, SetupDirection } from '@atp/types';
import { computeFill, round2 } from '../../paper-trading/paper-fill';
import { OhlcvBar } from '../indicators';
import { LabTrade } from './engine';
import { istDate } from './live';

export const PORTFOLIO = { capital: 100_000, maxPositions: 5, maxPositionFraction: 0.25, riskFraction: 0.01 };
const DAY_MS = 86_400_000;

function deepestFall(values: number[]): number {
  let peak = values[0] ?? 0;
  let worst = 0;
  for (const v of values) {
    peak = Math.max(peak, v);
    if (peak > 0) worst = Math.max(worst, (peak - v) / peak);
  }
  return round2(worst * 100);
}

function yearly(start: number, end: number, years: number): number {
  return years > 0 && end > 0 ? round2(((end / start) ** (1 / years) - 1) * 100) : 0;
}

/**
 * What one account would have done taking a daily strategy's trades: limited cash, at most five positions,
 * 1% of equity risked per trade. Equity is marked at each day's close, and compared with holding NIFTY.
 * When more signals arrive than there is room for, they are taken in symbol order.
 */
export function simulatePortfolio(
  trades: LabTrade[],
  closeOn: (symbol: string, day: string) => number | undefined,
  index: OhlcvBar[],
): LabPortfolioDto | null {
  if (trades.length === 0) return null;
  const queue = [...trades].sort((a, b) => a.entryTime - b.entryTime || (b.priority ?? 0) - (a.priority ?? 0) || a.symbol.localeCompare(b.symbol));
  const firstDay = istDate(queue[0].entryTime);
  const days = index.map((b) => ({ day: istDate(Date.parse(b.openTime)), close: b.close })).filter((d) => d.day >= firstDay);
  if (days.length < 2) return null;

  let cash = PORTFOLIO.capital;
  let equity = PORTFOLIO.capital;
  let open: Array<{ trade: LabTrade; quantity: number; mark: number }> = [];
  const curve = [PORTFOLIO.capital];
  let next = 0;
  let taken = 0;

  const close = (day: string) => {
    open = open.filter((p) => {
      if (istDate(p.trade.exitTime) > day) return true;
      cash += computeFill(SetupDirection.SELL, p.trade.exit, p.quantity).cashDelta;
      return false;
    });
  };

  for (const { day } of days) {
    close(day);
    for (; next < queue.length && istDate(queue[next].entryTime) <= day; next++) {
      const trade = queue[next];
      if (open.length >= PORTFOLIO.maxPositions || open.some((p) => p.trade.symbol === trade.symbol)) continue;
      const risk = trade.entry - trade.stop;
      const quantity = Math.floor(
        Math.min(
          (equity * PORTFOLIO.riskFraction) / risk,
          (equity * PORTFOLIO.maxPositionFraction) / trade.entry,
          (cash - 40) / (trade.entry * 1.001),
        ),
      );
      if (quantity < 1) continue;
      cash += computeFill(SetupDirection.BUY, trade.entry, quantity).cashDelta;
      open.push({ trade, quantity, mark: trade.entry });
      taken += 1;
    }
    close(day); // stopped out on the entry day
    for (const p of open) p.mark = closeOn(p.trade.symbol, day) ?? p.mark;
    equity = cash + open.reduce((sum, p) => sum + p.quantity * p.mark, 0);
    curve.push(equity);
  }

  const years = (Date.parse(days[days.length - 1].day) - Date.parse(days[0].day)) / (365.25 * DAY_MS);
  const niftyStart = days[0].close;
  const niftyEnd = days[days.length - 1].close;
  return {
    from: days[0].day,
    capital: PORTFOLIO.capital,
    finalValue: Math.round(equity),
    cagrPercent: yearly(PORTFOLIO.capital, equity, years),
    maxDrawdownPercent: deepestFall(curve),
    tradesTaken: taken,
    niftyFinalValue: Math.round((PORTFOLIO.capital * niftyEnd) / niftyStart),
    niftyCagrPercent: yearly(niftyStart, niftyEnd, years),
    niftyMaxDrawdownPercent: deepestFall(days.map((d) => d.close)),
  };
}

/** The last pass rule for a daily strategy: the same money must have done better than holding NIFTY. */
export const beatsNifty = (p: LabPortfolioDto | null | undefined): boolean => !!p && p.finalValue > p.niftyFinalValue;

/** Trades and average net result for each calendar year of entry. */
export function byYear(trades: LabTrade[]): Array<{ year: number; trades: number; avgR: number }> {
  const years = new Map<number, number[]>();
  for (const t of trades) {
    const year = Number(istDate(t.entryTime).slice(0, 4));
    years.set(year, [...(years.get(year) ?? []), t.r]);
  }
  return [...years.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([year, rs]) => ({ year, trades: rs.length, avgR: Math.round((rs.reduce((a, r) => a + r, 0) / rs.length) * 1000) / 1000 }));
}
