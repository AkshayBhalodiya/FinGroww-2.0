import { BriefingDto, PaperDay, paperExitText, paperSymbolLabel } from '@atp/types';
import { getNseMarketSession } from '../market-data/nse-market-hours';

const IST_OFFSET_MINUTES = 330;
const istMinutes = (now: Date) => (now.getUTCHours() * 60 + now.getUTCMinutes() + IST_OFFSET_MINUTES) % 1440;
const minutesOf = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};

export function inQuietHours(now: Date, start?: string, end?: string): boolean {
  if (!start || !end) return false;
  const at = istMinutes(now);
  const from = minutesOf(start);
  const to = minutesOf(end);
  return from <= to ? at >= from && at < to : at >= from || at < to;
}

/** `lastSentDay` is the IST date of the previous briefing, so each trading day gets at most one. */
export function briefingDue(now: Date, lastSentDay?: string): boolean {
  const session = getNseMarketSession(now);
  if (session.sessionLabel === 'WEEKEND' || session.sessionLabel === 'HOLIDAY') return false;
  const at = istMinutes(now);
  return session.istDate !== lastSentDay && at >= 9 * 60 && at < 15 * 60 + 30;
}

/** After the close, so the day's exits are all in. */
export function eveningReportDue(now: Date, lastSentDay?: string): boolean {
  const session = getNseMarketSession(now);
  if (session.sessionLabel === 'WEEKEND' || session.sessionLabel === 'HOLIDAY') return false;
  return session.istDate !== lastSentDay && istMinutes(now) >= 15 * 60 + 45;
}

const signedRupees = (n: number) => `${n < 0 ? '-' : '+'}₹${Math.abs(n).toLocaleString('en-IN')}`;

export function formatDayReport(d: PaperDay): string {
  const lines = [`Paper trading on ${d.day}`];
  if (d.bought.length > 0) {
    lines.push('', 'Bought:');
    for (const o of d.bought) lines.push(`• ${paperSymbolLabel(o.symbol)} qty ${o.quantity} at ₹${o.fillPrice ?? o.requestedPrice}`);
  }
  if (d.sold.length > 0) {
    lines.push('', 'Sold:');
    for (const t of d.sold) {
      lines.push(`• ${paperSymbolLabel(t.symbol)} qty ${t.quantity} at ₹${t.sellPrice}: ${signedRupees(t.pnl)} (${paperExitText(t.exitReason)})`);
    }
    lines.push('', `Result of finished trades: ${signedRupees(d.realised)}`);
  }
  lines.push('', 'Paper trading is simulated. This is not investment advice.');
  return lines.join('\n');
}

export function formatBriefing(b: BriefingDto): string {
  const lines = [`Market: ${b.mood} — ${b.moodReason}`, ''];
  if (b.setups.length === 0) lines.push('No live scanner setups yet.');
  else {
    lines.push('Top setups:');
    for (const s of b.setups) lines.push(`• ${s.symbol} ${s.direction} ${s.score}/100, entry ${s.entryMin}–${s.entryMax}, SL ${s.stopLoss}`);
  }
  lines.push('');
  if (b.positions.length === 0) lines.push('No open paper positions.');
  else {
    lines.push('Open paper positions:');
    for (const p of b.positions) lines.push(`• ${p.symbol} qty ${p.quantity} @ ${p.averagePrice}`);
  }
  lines.push('', `Active price alerts: ${b.activeAlerts}`, 'Paper trading is simulated. This is not investment advice.');
  return lines.join('\n');
}
