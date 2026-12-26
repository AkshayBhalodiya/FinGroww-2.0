/** NSE cash session: Mon-Fri 09:15-15:30 IST (no holiday calendar; holidays simply return no new quotes). */
export function isMarketOpen(now: Date = new Date()): boolean {
  const ist = new Date(now.getTime() + 5.5 * 3600 * 1000);
  const day = ist.getUTCDay();
  if (day === 0 || day === 6) return false;
  const minutes = ist.getUTCHours() * 60 + ist.getUTCMinutes();
  return minutes >= 9 * 60 + 15 && minutes <= 15 * 60 + 30;
}
