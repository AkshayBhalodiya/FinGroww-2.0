export type MarketSessionLabel = 'LIVE_MARKET' | 'WEEKEND' | 'HOLIDAY' | 'AFTER_HOURS';

export interface NseMarketSessionStatus {
  open: boolean;
  sessionLabel: MarketSessionLabel;
  reason: string;
  istDate: string;
  istTime: string;
}

/** Standard NSE equity holidays (YYYY-MM-DD in IST); extendable via NSE_HOLIDAYS env (comma-separated). */
const DEFAULT_NSE_HOLIDAYS = new Set<string>([
  '2026-01-26', // Republic Day
  '2026-03-03', // Holi
  '2026-03-26', // Shri Ram Navami
  '2026-03-31', // Shri Mahavir Jayanti
  '2026-04-03', // Good Friday
  '2026-04-14', // Dr. B.R. Ambedkar Jayanti
  '2026-05-01', // Maharashtra Day
  '2026-05-28', // Bakri Id
  '2026-06-26', // Muharram
  '2026-09-14', // Ganesh Chaturthi
  '2026-10-02', // Mahatma Gandhi Jayanti
  '2026-10-20', // Dussehra
  '2026-11-10', // Diwali Balipratipada
  '2026-11-24', // Guru Nanak Jayanti
  '2026-12-25', // Christmas
  // 2027 weekday holidays (NSE circular CMTR/78111, 22 Dec 2026), as republished by secondary sources.
  '2027-01-26', // Republic Day
  '2027-03-10', // Id-Ul-Fitr
  '2027-03-22', // Holi
  '2027-03-26', // Good Friday
  '2027-04-14', // Dr. B.R. Ambedkar Jayanti
  '2027-04-15', // Shri Ram Navami
  '2027-04-19', // Shri Mahavir Jayanti
  '2027-05-17', // Bakri Id
  '2027-06-16', // Muharram
  '2027-10-29', // Diwali Laxmi Pujan
]);

/** Holidays from the database, loaded by HolidaySync. */
let storedHolidays: string[] = [];

export function setStoredHolidays(dates: string[]): void {
  storedHolidays = dates;
}

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

export function getNseMarketSession(now = new Date(), extraHolidays?: string[]): NseMarketSessionStatus {
  const ist = new Date(now.getTime() + IST_OFFSET_MS);
  const istDate = ist.toISOString().slice(0, 10);
  const hh = String(ist.getUTCHours()).padStart(2, '0');
  const mm = String(ist.getUTCMinutes()).padStart(2, '0');
  const istTime = `${hh}:${mm} IST`;
  const day = ist.getUTCDay(); // 0=Sun, 6=Sat

  const envHolidays = (process.env.NSE_HOLIDAYS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const holidays = new Set([...DEFAULT_NSE_HOLIDAYS, ...envHolidays, ...storedHolidays, ...(extraHolidays ?? [])]);

  if (day === 0 || day === 6) {
    return {
      open: false,
      sessionLabel: 'WEEKEND',
      reason: `NSE market is closed for the weekend (${day === 0 ? 'Sunday' : 'Saturday'}, ${istTime}). Paper trading resumes Monday 09:15 IST.`,
      istDate,
      istTime,
    };
  }

  if (holidays.has(istDate)) {
    return {
      open: false,
      sessionLabel: 'HOLIDAY',
      reason: `NSE market is closed today (${istDate}) for a market holiday. Paper trading is closed.`,
      istDate,
      istTime,
    };
  }

  const mins = ist.getUTCHours() * 60 + ist.getUTCMinutes();
  const openMins = 9 * 60 + 15; // 09:15 IST
  const closeMins = 15 * 60 + 30; // 15:30 IST

  if (mins < openMins || mins >= closeMins) {
    return {
      open: false,
      sessionLabel: 'AFTER_HOURS',
      reason: `NSE market is closed (${istTime}). Paper trading is open Mon–Fri, 09:15–15:30 IST only.`,
      istDate,
      istTime,
    };
  }

  return {
    open: true,
    sessionLabel: 'LIVE_MARKET',
    reason: `NSE market is open (${istTime}). Orders execute at live server price.`,
    istDate,
    istTime,
  };
}
