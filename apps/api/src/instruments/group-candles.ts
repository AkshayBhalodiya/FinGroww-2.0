import { ProviderCandle } from '../market-data/market-data.provider';

const DAY_MS = 86_400_000;
/** 09:15 and 15:30 IST as time after UTC midnight. */
const SESSION_OPEN_MS = 225 * 60_000;
const SESSION_CLOSE_MS = 600 * 60_000;

const sessionEnd = (time: Date): number => Math.floor(time.getTime() / DAY_MS) * DAY_MS + SESSION_CLOSE_MS;

/** Merges bars into steps counted from 09:15 IST. Also folds in the running price a source appends as its own row. */
export function groupCandles(bars: ProviderCandle[], stepMs: number): ProviderCandle[] {
  const out: ProviderCandle[] = [];
  for (const bar of [...bars].sort((a, b) => a.time.getTime() - b.time.getTime())) {
    // A row stamped at or after the close belongs to the session's last bar.
    const at = Math.min(bar.time.getTime(), sessionEnd(bar.time) - 1);
    const start = Math.floor((at - SESSION_OPEN_MS) / stepMs) * stepMs + SESSION_OPEN_MS;
    const last = out[out.length - 1];
    if (!last || last.time.getTime() !== start) {
      out.push({ ...bar, time: new Date(start) });
      continue;
    }
    last.high = Math.max(last.high, bar.high);
    last.low = Math.min(last.low, bar.low);
    last.close = bar.close;
    last.volume += bar.volume;
  }
  return out;
}

/** A bar is complete when its step has passed, or the session it belongs to has ended. */
export function barClosed(start: Date, stepMs: number, now: number): boolean {
  return Math.min(start.getTime() + stepMs, sessionEnd(start)) <= now;
}
