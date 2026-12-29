import { OhlcvBar } from '../indicators';
import { LabStrategy } from './strategies';

const IST_MS = 330 * 60_000;
export const istDate = (time: number) => new Date(time + IST_MS).toISOString().slice(0, 10);

interface Candle { time: Date; open: number; high: number; low: number; close: number; volume: number }

/** 16:00 IST on the latest trading day that has reached it: the data a current report must include. */
export function lastSessionClose(now: Date, isTradingDay: (time: Date) => boolean): Date | null {
  for (let back = 0; back < 15; back++) {
    const day = istDate(now.getTime() - back * 86_400_000);
    const close = new Date(Date.parse(`${day}T16:00:00+05:30`));
    if (close <= now && isTradingDay(close)) return close;
  }
  return null;
}

/** Completed bars only: a forming day or 15-minute bar is dropped. */
export function closedBars(candles: Candle[], interval: '15m' | '1d', now: Date): OhlcvBar[] {
  const today = istDate(now.getTime());
  const dayDone = ((now.getTime() + IST_MS) % 86_400_000) / 60_000 >= 15 * 60 + 30;
  return candles
    .filter((c) =>
      interval === '15m'
        ? c.time.getTime() + 15 * 60_000 <= now.getTime()
        : istDate(c.time.getTime()) < today || (istDate(c.time.getTime()) === today && dayDone),
    )
    .map((c) => ({ openTime: c.time.toISOString(), open: c.open, high: c.high, low: c.low, close: c.close, volume: c.volume, isClosed: true }));
}

/** True on days when the index's previous close was above its 200-day average: the auto-trade market filter. */
export function marketFilter(index: OhlcvBar[], period = 200): (time: number) => boolean {
  const days: string[] = [];
  const up: boolean[] = [];
  let sum = 0;
  index.forEach((b, i) => {
    sum += b.close - (i >= period ? index[i - period].close : 0);
    days.push(istDate(Date.parse(b.openTime)));
    up.push(i >= period - 1 && b.close > sum / period);
  });
  return (time) => {
    const day = istDate(time);
    let low = 0;
    let high = days.length;
    while (low < high) {
      const mid = (low + high) >> 1;
      if (days[mid] < day) low = mid + 1;
      else high = mid;
    }
    return low > 0 && up[low - 1];
  };
}

/** The strategy's signal on the last bar, if any. */
export function latestSignal(strategy: LabStrategy, bars: OhlcvBar[]) {
  const last = bars.length - 1;
  if (last < strategy.warmup) return null;
  const signal = strategy.prepare(bars).signal(last);
  if (!signal) return null;
  return { close: bars[last].close, stop: signal.stop, barDate: istDate(Date.parse(bars[last].openTime)) };
}

/**
 * Whether a position bought at `enteredAt` should now be sold by the strategy's own rule: its exit
 * condition on a completed bar since entry, or its maximum holding period.
 */
export function ruleExitDue(strategy: LabStrategy, bars: OhlcvBar[], enteredAt: Date): boolean {
  const entryDay = istDate(enteredAt.getTime());
  const first = bars.findIndex((b) => istDate(Date.parse(b.openTime)) >= entryDay);
  if (first < 0) return false;
  if (bars.length - first >= strategy.maxHold) return true;
  const { exit } = strategy.prepare(bars);
  if (!exit) return false;
  for (let i = first; i < bars.length; i++) if (exit(i)) return true;
  return false;
}
