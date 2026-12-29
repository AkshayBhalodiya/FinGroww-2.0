import { SetupDirection } from '@atp/types';
import { ENTRY_ZONE_TOLERANCE, MIN_TREND_ADX, planEntry, planTrailingStop } from '../../paper-trading/auto-trade-rules';
import { verifyCandidate } from '../../setups/verify-candidate';
import { BreakoutStrategyService } from '../breakout-strategy.service';
import { OhlcvBar } from '../indicators';
import { computeAdx } from '../indicators-extended';
import { detectMarketRegime, TrendRegime } from '../market-regime.engine';
import { LabTrade, netR } from './engine';
import { istDate } from './live';

export const SCANNER_ROW = {
  id: 'AI_SCANNER',
  name: 'Current AI Scanner',
  horizon: 'SWING' as const,
  rules: 'What the AI Trade Desk and auto-trade use today: its setup, its history check, a clear trend (ADX 22 or more) with NIFTY above its 50-day average, its entry zone, stop, trailing stop and second target.',
};

const DAY_MS = 86_400_000;
/** The live scanner reads 120 calendar days. */
const SCAN_WINDOW_MS = 120 * DAY_MS;
const CORPORATE_ACTION_GAP = 0.3;

function windowEnding(bars: OhlcvBar[], times: number[], i: number) {
  let j = i;
  while (j > 0 && times[i] - times[j - 1] < SCAN_WINDOW_MS) j--;
  return bars.slice(j, i + 1).map((b) => ({ ...b, isClosed: true }));
}

/** The index trend the scanner would have seen on each day. */
export function indexRegimes(index: OhlcvBar[]): Map<string, TrendRegime> {
  const times = index.map((b) => Date.parse(b.openTime));
  const regimes = new Map<string, TrendRegime>();
  for (let i = 51; i < index.length; i++) {
    const regime = detectMarketRegime(windowEnding(index, times, i));
    if (regime) regimes.set(istDate(times[i]), regime.trendRegime);
  }
  return regimes;
}

/** Where auto-trade would have bought on the day after the signal, if price reached the entry zone. */
function entryPrice(bar: OhlcvBar, zone: { min: number; max: number }): number | null {
  if (bar.open >= zone.min * (1 - ENTRY_ZONE_TOLERANCE) && bar.open <= zone.max * (1 + ENTRY_ZONE_TOLERANCE)) return bar.open;
  if (bar.open > zone.max) return bar.low <= zone.max ? zone.max : null;
  return bar.high >= zone.min ? zone.min : null;
}

/**
 * Replays the live scanner and auto-trade exits on daily bars. Only daily prices are known, so a bar that
 * touches both stop and target counts as stopped, and trades still open at the end are not counted.
 */
export function replayScanner(
  strategy: BreakoutStrategyService,
  bars: OhlcvBar[],
  symbol: string,
  regimes: Map<string, TrendRegime>,
  allow: (time: number) => boolean,
  minAdx = MIN_TREND_ADX,
): LabTrade[] {
  const adx = computeAdx(bars, 14);
  const times = bars.map((b) => Date.parse(b.openTime));
  const trades: LabTrade[] = [];

  for (let i = 82; i < bars.length - 1; i++) {
    const k = i + 1;
    if (!allow(times[k]) || (minAdx > 0 && !(adx[i] >= minAdx))) continue;
    const window = windowEnding(bars, times, i);
    if (window.length < 60) continue;
    const setup = strategy.evaluateDirectionalSetup(window, symbol, undefined, { indexTrendRegime: regimes.get(istDate(times[i])) });
    if (!setup || setup.direction !== SetupDirection.BUY) continue;
    if (!verifyCandidate(strategy, window, symbol, 'DIRECTIONAL', setup).passed) continue;
    const entry = entryPrice(bars[k], setup.entryZone);
    if (entry === null) continue;
    const plan = planEntry({ ltp: entry, setup, equity: 100_000, availableCash: 100_000, riskPercent: 1 });
    if (!plan.ok) continue;

    let stop = plan.stopLoss;
    let exit: { price: number; index: number; reason: LabTrade['reason'] } | null = null;
    let discard = false;
    for (let j = k; j < bars.length && !exit; j++) {
      const bar = bars[j];
      if (j > k && Math.abs(bar.open / bars[j - 1].close - 1) > CORPORATE_ACTION_GAP) {
        discard = true;
        break;
      }
      if (j > k && bar.open <= stop) exit = { price: bar.open, index: j, reason: 'STOP' };
      else if (bar.low <= stop) exit = { price: stop, index: j, reason: 'STOP' };
      else if (j === k) continue;
      else if (bar.high >= plan.target) exit = { price: Math.max(plan.target, bar.open), index: j, reason: 'TARGET' };
      else {
        // The stop ratchets from the day's high; a close back under the new stop means it was hit afterwards.
        const move = planTrailingStop({ averagePrice: entry, quantity: plan.quantity, stopLoss: stop, target: plan.trailTarget, ltp: Math.min(bar.high, plan.target - 0.01) });
        if (move) {
          stop = move.stopLoss;
          if (bar.close <= stop) exit = { price: stop, index: j, reason: 'STOP' };
        }
      }
    }
    if (discard) continue;
    if (!exit) break;
    trades.push({
      symbol,
      entryTime: times[k],
      exitTime: times[exit.index],
      entry,
      exit: exit.price,
      stop: plan.stopLoss,
      priority: setup.score,
      r: netR(entry, exit.price, plan.stopLoss),
      reason: exit.reason,
    });
    i = Math.max(i, exit.index - 1);
  }
  return trades;
}
