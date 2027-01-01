export interface ZthBar {
  time: Date;
  open: number;
  high: number;
  low: number;
  close: number;
}

export type ZthSide = 'CE' | 'PE';

export const ZTH_MODULE_RULES = {
  /** Wall reversal: price this far from max pain, and this far from VWAP on the same side. */
  wallStretchPct: 0.5,
  vwapStretchPct: 0.3,
  /** Afternoon breakout: the hour before must be no wider than this. */
  tightBars: 12,
  tightRangePct: 0.35,
  /** IST minutes after midnight. */
  afternoonFrom: 12 * 60 + 45,
} as const;

const BAR_MS = 5 * 60_000;
const IST_MS = 5.5 * 3_600_000;
const istDate = (time: Date) => new Date(time.getTime() + IST_MS).toISOString().slice(0, 10);
const istMinutes = (time: Date) => new Date(time.getTime() + IST_MS).getUTCHours() * 60 + new Date(time.getTime() + IST_MS).getUTCMinutes();

/** Today's finished bars, oldest first. */
function closedToday(bars: ZthBar[], now: Date): ZthBar[] {
  return bars
    .filter((b) => b.time.getTime() + BAR_MS <= now.getTime() && istDate(b.time) === istDate(now))
    .sort((a, b) => a.time.getTime() - b.time.getTime());
}

/** A stretched move away from max pain and VWAP whose last bar has turned back. */
export function wallReversal(bars: ZthBar[], options: { now: Date; vwap: number | null; maxPain: number | null }): ZthSide | null {
  const day = closedToday(bars, options.now);
  const last = day[day.length - 1];
  const before = day[day.length - 2];
  const { vwap, maxPain } = options;
  if (!last || !before || !vwap || !maxPain) return null;
  const from = (level: number) => ((last.close - level) / level) * 100;
  const { wallStretchPct: wall, vwapStretchPct: mean } = ZTH_MODULE_RULES;
  if (from(maxPain) >= wall && from(vwap) >= mean && last.close < last.open && last.close < before.close) return 'PE';
  if (from(maxPain) <= -wall && from(vwap) <= -mean && last.close > last.open && last.close > before.close) return 'CE';
  return null;
}

/** After 12:45, a close that leaves a tight hour of trading. */
export function afternoonBreakout(bars: ZthBar[], now: Date): ZthSide | null {
  const day = closedToday(bars, now);
  const last = day[day.length - 1];
  const hour = day.slice(-ZTH_MODULE_RULES.tightBars - 1, -1);
  if (!last || hour.length < ZTH_MODULE_RULES.tightBars || istMinutes(last.time) < ZTH_MODULE_RULES.afternoonFrom) return null;
  const high = Math.max(...hour.map((b) => b.high));
  const low = Math.min(...hour.map((b) => b.low));
  if (((high - low) / last.close) * 100 > ZTH_MODULE_RULES.tightRangePct) return null;
  return last.close > high ? 'CE' : last.close < low ? 'PE' : null;
}
