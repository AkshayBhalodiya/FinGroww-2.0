import { SetupDirection } from '@atp/types';
import { computeFill, round2 } from '../../paper-trading/paper-fill';
import { OhlcvBar } from '../indicators';
import { LabStrategy } from './strategies';

/** Rupees lost when a trade hits its stop, and the most money one trade may use. */
export const RISK_PER_TRADE = 1000;
export const MAX_POSITION_VALUE = 25_000;
/** A jump this large between two bars is an unadjusted split or bonus, not a price move. */
const CORPORATE_ACTION_GAP = 0.3;
const IST_MS = 330 * 60_000;
const SQUARE_OFF_MINUTE = 15 * 60 + 15;

export type ExitReason = 'STOP' | 'TARGET' | 'RULE' | 'TIME' | 'SQUARE_OFF';

export interface LabTrade {
  symbol: string;
  entryTime: number;
  exitTime: number;
  entry: number;
  exit: number;
  stop: number;
  /** Higher is bought first when several signals share a day. */
  priority?: number;
  /** Net profit after slippage and charges, as a multiple of the money risked. */
  r: number;
  reason: ExitReason;
}

const istDay = (ms: number) => Math.floor((ms + IST_MS) / 86_400_000);
const istMinute = (ms: number) => Math.floor(((ms + IST_MS) % 86_400_000) / 60_000);

export function netR(entry: number, exit: number, stop: number): number {
  const risk = entry - stop;
  const quantity = Math.max(1, Math.floor(Math.min(RISK_PER_TRADE / risk, MAX_POSITION_VALUE / entry)));
  const pnl = computeFill(SetupDirection.BUY, entry, quantity).cashDelta + computeFill(SetupDirection.SELL, exit, quantity).cashDelta;
  return round2(pnl / (quantity * risk));
}

/**
 * Long-only replay of one strategy on one symbol. A signal on a closed bar is bought at the next bar's open.
 * When a bar touches both stop and target the stop is taken, and trades still open at the end are not counted.
 */
export function simulate(
  strategy: LabStrategy,
  bars: OhlcvBar[],
  symbol: string,
  allow: (time: number) => boolean = () => true,
): LabTrade[] {
  const intraday = strategy.interval !== '1d';
  const times = bars.map((b) => Date.parse(b.openTime));
  const run = strategy.prepare(bars);
  const trades: LabTrade[] = [];

  for (let i = strategy.warmup; i < bars.length - 1; i++) {
    const signal = run.signal(i);
    if (!signal) continue;
    const k = i + 1;
    if (intraday && (istDay(times[k]) !== istDay(times[i]) || istMinute(times[k]) >= SQUARE_OFF_MINUTE)) continue;
    const entry = bars[k].open;
    if (entry <= signal.stop || (signal.target !== undefined && entry >= signal.target) || !allow(times[k])) continue;

    let exit: { price: number; index: number; reason: ExitReason } | null = null;
    let discard = false;
    for (let j = k; j < bars.length && !exit; j++) {
      const bar = bars[j];
      if (j > k && Math.abs(bar.open / bars[j - 1].close - 1) > CORPORATE_ACTION_GAP) {
        discard = true;
        break;
      }
      // On the entry bar the open is the entry itself, so only the range after it can exit.
      if (j > k && bar.open <= signal.stop) exit = { price: bar.open, index: j, reason: 'STOP' };
      else if (bar.low <= signal.stop) exit = { price: signal.stop, index: j, reason: 'STOP' };
      else if (signal.target !== undefined && bar.high >= signal.target) {
        exit = { price: Math.max(signal.target, j > k ? bar.open : signal.target), index: j, reason: 'TARGET' };
      } else if (intraday && (j + 1 >= bars.length || istDay(times[j + 1]) !== istDay(times[k]) || istMinute(times[j + 1]) >= SQUARE_OFF_MINUTE)) {
        // The last bar of the data may be a day still in progress; only a later bar proves the day ended.
        if (j + 1 >= bars.length) break;
        exit = { price: bar.close, index: j, reason: 'SQUARE_OFF' };
      } else if (run.exit?.(j) && j + 1 < bars.length) exit = { price: bars[j + 1].open, index: j + 1, reason: 'RULE' };
      else if (j - k + 1 >= strategy.maxHold) exit = { price: bar.close, index: j, reason: 'TIME' };
    }
    if (discard) continue;
    if (!exit) break;
    trades.push({
      symbol,
      entryTime: times[k],
      exitTime: times[exit.index],
      entry,
      exit: exit.price,
      stop: signal.stop,
      r: netR(entry, exit.price, signal.stop),
      reason: exit.reason,
    });
    i = Math.max(i, exit.index - 1);
  }
  return trades;
}

export interface LabStats {
  trades: number;
  winRate: number;
  /** Average net R per trade. */
  avgR: number;
  /** Total R won divided by total R lost; null when nothing was lost. */
  profitFactor: number | null;
  /** Deepest fall in cumulative R, in exit order, across all symbols. */
  maxDrawdownR: number;
}

export function summarize(trades: LabTrade[]): LabStats {
  const won = trades.filter((t) => t.r > 0).reduce((a, t) => a + t.r, 0);
  const lost = -trades.filter((t) => t.r <= 0).reduce((a, t) => a + t.r, 0);
  let equity = 0;
  let peak = 0;
  let drawdown = 0;
  for (const t of [...trades].sort((a, b) => a.exitTime - b.exitTime)) {
    equity += t.r;
    peak = Math.max(peak, equity);
    drawdown = Math.max(drawdown, peak - equity);
  }
  const n = trades.length;
  return {
    trades: n,
    winRate: n ? Math.round((trades.filter((t) => t.r > 0).length / n) * 1000) / 10 : 0,
    avgR: n ? Math.round(((won - lost) / n) * 1000) / 1000 : 0,
    profitFactor: lost > 0 ? round2(won / lost) : null,
    maxDrawdownR: round2(drawdown),
  };
}

/** The pass rules. Fixed before the first run so results cannot move the bar. */
export const PASS_RULES = { minOlderTrades: 100, minNewerTrades: 50, minProfitFactor: 1.15, minNewerProfitFactor: 1.05 };

export interface LabVerdict {
  passed: boolean;
  reasons: string[];
  all: LabStats;
  older: LabStats;
  newer: LabStats;
}

/** `split` separates the older period from the newer one; a strategy has to earn in both. */
export function judge(trades: LabTrade[], split: number): LabVerdict {
  const all = summarize(trades);
  const older = summarize(trades.filter((t) => t.entryTime < split));
  const newer = summarize(trades.filter((t) => t.entryTime >= split));
  const reasons: string[] = [];
  const factor = (s: LabStats) => s.profitFactor ?? (s.avgR > 0 ? Infinity : 0);

  if (older.trades < PASS_RULES.minOlderTrades || newer.trades < PASS_RULES.minNewerTrades) {
    reasons.push(`Too few trades to judge (${older.trades} older, ${newer.trades} newer)`);
  }
  if (older.avgR <= 0) reasons.push('Lost money after costs in the older period');
  if (newer.avgR <= 0) reasons.push('Lost money after costs in the newer period');
  if (factor(all) < PASS_RULES.minProfitFactor) reasons.push(`Profit factor ${all.profitFactor} is below ${PASS_RULES.minProfitFactor}`);
  if (factor(newer) < PASS_RULES.minNewerProfitFactor) reasons.push(`Newer period profit factor ${newer.profitFactor} is below ${PASS_RULES.minNewerProfitFactor}`);
  return { passed: reasons.length === 0, reasons, all, older, newer };
}
