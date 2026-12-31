import { ComeBackLevels, ComeBackLogEntry, ComeBackSide, ComeBackSignals, ComeBackTier } from '@atp/types';
import { round2 } from '../strategy/indicators';

export interface ComeBackBar {
  time: Date;
  open: number;
  high: number;
  low: number;
  close: number;
}

export interface ComeBackResult {
  /** IST date of the newest session with a closed bar. */
  sessionDate: string | null;
  barTime: string | null;
  levels: ComeBackLevels | null;
  signals: ComeBackSignals;
  efficiency: number;
  barFlips: number;
  sideways: boolean;
  log: ComeBackLogEntry[];
}

export const COMEBACK_RULES = {
  openingBars: 3,
  trendBars: 6,
  minEfficiency: 0.35,
  maxFlips: 3,
  /** IST minutes after midnight: no new entry after 14:30. */
  cutoffMinutes: 14 * 60 + 30,
} as const;

const BAR_MS = 5 * 60_000;
const IST_MS = 5.5 * 3_600_000;

const ist = (time: Date) => new Date(time.getTime() + IST_MS);
const istDate = (time: Date) => ist(time).toISOString().slice(0, 10);
const istMinutes = (time: Date) => ist(time).getUTCHours() * 60 + ist(time).getUTCMinutes();
const highOf = (bars: ComeBackBar[]) => round2(Math.max(...bars.map((b) => b.high)));
const lowOf = (bars: ComeBackBar[]) => round2(Math.min(...bars.map((b) => b.low)));

/** How steady the last few closes were: net move against the path walked, and how often it turned. */
function trend(closes: number[]): { efficiency: number; flips: number } {
  let path = 0;
  let flips = 0;
  let last = 0;
  for (let i = 1; i < closes.length; i += 1) {
    const move = closes[i] - closes[i - 1];
    path += Math.abs(move);
    const sign = Math.sign(move);
    if (sign !== 0 && last !== 0 && sign !== last) flips += 1;
    if (sign !== 0) last = sign;
  }
  const net = closes.length > 1 ? Math.abs(closes[closes.length - 1] - closes[0]) : 0;
  return { efficiency: path > 0 ? round2(net / path) : 0, flips };
}

/** 5, 10 and 15 minute direction: the last close against one, two and three bars back. */
function directions(closes: number[]) {
  const now = closes[closes.length - 1];
  const against = (back: number) => {
    const then = closes[closes.length - 1 - back];
    return then === undefined || now === then ? ('FLAT' as const) : now > then ? ('UP' as const) : ('DOWN' as const);
  };
  return { m5: against(1), m10: against(2), m15: against(3) };
}

function breakout(close: number, levels: ComeBackLevels): { side: ComeBackSide; tier: ComeBackTier } | null {
  const above = (level: number | null) => level !== null && close > level;
  const below = (level: number | null) => level !== null && close < level;
  if (close > levels.orbHigh) return { side: 'CE', tier: above(levels.fiveDayHigh) ? 'A' : above(levels.prevDayHigh) ? 'B' : 'C' };
  if (close < levels.orbLow) return { side: 'PE', tier: below(levels.fiveDayLow) ? 'A' : below(levels.prevDayLow) ? 'B' : 'C' };
  return null;
}

export function evaluateComeBack(bars: ComeBackBar[], options: { now: Date; minRange: number }): ComeBackResult {
  const empty: ComeBackResult = {
    sessionDate: null, barTime: null, levels: null, signals: { orb: null, range: null }, efficiency: 0, barFlips: 0, sideways: false, log: [],
  };
  const closed = bars
    .filter((b) => b.time.getTime() + BAR_MS <= options.now.getTime())
    .sort((a, b) => a.time.getTime() - b.time.getTime());
  if (closed.length === 0) return empty;

  const sessions = new Map<string, ComeBackBar[]>();
  for (const b of closed) sessions.set(istDate(b.time), [...(sessions.get(istDate(b.time)) ?? []), b]);
  const dates = [...sessions.keys()];
  const sessionDate = dates[dates.length - 1];
  const day = sessions.get(sessionDate)!;
  const before = dates.slice(-6, -1).map((d) => sessions.get(d)!);
  const prevDay = before[before.length - 1];
  const earlier = before.flat();
  const opening = day.slice(0, COMEBACK_RULES.openingBars);
  const fixed = {
    orbHigh: highOf(opening),
    orbLow: lowOf(opening),
    prevDayHigh: prevDay ? highOf(prevDay) : null,
    prevDayLow: prevDay ? lowOf(prevDay) : null,
    fiveDayHigh: earlier.length ? highOf(earlier) : null,
    fiveDayLow: earlier.length ? lowOf(earlier) : null,
  };

  const log: ComeBackLogEntry[] = [];
  let latest = { efficiency: 0, barFlips: 0, sideways: false };
  let levels: ComeBackLevels = { ...fixed, dayHigh: highOf(day), dayLow: lowOf(day) };
  let signals: ComeBackSignals = { orb: null, range: null };

  for (let i = 0; i < day.length; i += 1) {
    const soFar = day.slice(0, i + 1);
    const closes = soFar.map((b) => b.close);
    const { efficiency, flips } = trend(closes.slice(-(COMEBACK_RULES.trendBars + 1)));
    const sideways = closes.length > COMEBACK_RULES.trendBars && (efficiency < COMEBACK_RULES.minEfficiency || flips > COMEBACK_RULES.maxFlips);
    latest = { efficiency, barFlips: flips, sideways };
    if (i < COMEBACK_RULES.openingBars) continue;

    levels = { ...fixed, dayHigh: highOf(soFar), dayLow: lowOf(soFar) };
    const orb = breakout(day[i].close, levels);
    const mtf = directions(closes);
    const aligned = mtf.m5 !== 'FLAT' && mtf.m5 === mtf.m10 && mtf.m10 === mtf.m15;
    const wide = levels.dayHigh - levels.dayLow >= options.minRange;
    const range = wide && aligned && !sideways ? { side: mtf.m5 === 'UP' ? ('CE' as const) : ('PE' as const) } : null;
    signals = { orb, range };
    log.push({ time: day[i].time.toISOString(), close: day[i].close, orb: orb?.side ?? null, tier: orb?.tier ?? null, range: range?.side ?? null, sideways, efficiency, barFlips: flips });
  }

  const live = sessionDate === istDate(options.now) && istMinutes(options.now) <= COMEBACK_RULES.cutoffMinutes;
  return {
    sessionDate,
    barTime: day[day.length - 1].time.toISOString(),
    levels,
    signals: live ? signals : { orb: null, range: null },
    ...latest,
    log,
  };
}
