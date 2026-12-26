/**
 * IST session calendar (D4). IST is UTC+05:30 with no DST, so the offset is fixed.
 * Session 09:15 to 15:30. Entries 09:15 up to but not including 15:15 (15:15 is the square-off time).
 * `holidays` holds IST dates as YYYY-MM-DD. An empty list on a weekday is open with a warning, not a block.
 */
const IST_MS = 5.5 * 60 * 60 * 1000;
const SESSION_START = 9 * 60 + 15;
const ENTRY_CUTOFF = 15 * 60 + 15;
const SESSION_END = 15 * 60 + 30;

export interface IstParts {
  ymd: string;
  minutes: number;
  weekday: number;
}

export function istParts(date: Date): IstParts {
  const d = new Date(date.getTime() + IST_MS);
  return {
    ymd: d.toISOString().slice(0, 10),
    minutes: d.getUTCHours() * 60 + d.getUTCMinutes(),
    weekday: d.getUTCDay(),
  };
}

export type SessionReason = 'WEEKEND' | 'MARKET_HOLIDAY' | 'OUTSIDE_SESSION' | 'HOLIDAY_LIST_EMPTY';

export interface SessionStatus {
  open: boolean;
  entryAllowed: boolean;
  reason?: SessionReason;
}

export function sessionStatus(date: Date, holidays: ReadonlySet<string>): SessionStatus {
  const { ymd, minutes, weekday } = istParts(date);
  if (weekday === 0 || weekday === 6) return { open: false, entryAllowed: false, reason: 'WEEKEND' };
  if (holidays.has(ymd)) return { open: false, entryAllowed: false, reason: 'MARKET_HOLIDAY' };
  if (minutes < SESSION_START || minutes >= SESSION_END) {
    return { open: false, entryAllowed: false, reason: 'OUTSIDE_SESSION' };
  }
  if (minutes >= ENTRY_CUTOFF) return { open: true, entryAllowed: false, reason: 'OUTSIDE_SESSION' };
  if (holidays.size === 0) return { open: true, entryAllowed: true, reason: 'HOLIDAY_LIST_EMPTY' };
  return { open: true, entryAllowed: true };
}
