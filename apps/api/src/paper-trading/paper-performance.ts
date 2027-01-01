import type { PaperClosedTradeDto, PaperPerformanceDto, PaperPerformanceGroupDto, PaperPerformanceSummaryDto } from '@atp/types';
import { FUTURE_MARGIN_RATE, investedValue } from './derivatives';

/** One filled paper order, oldest first. */
export interface PerformanceFill {
  symbol: string;
  side: 'BUY' | 'SELL';
  quantity: number;
  price: number;
  charges: number;
  filledAt: string;
  exitReason?: string;
  origin?: 'AUTO' | 'MANUAL';
  strategy?: string;
  stopLoss?: number;
  targetPrice?: number;
  /** Stop given with the order, before any trailing or edit. */
  initialStop?: number;
  /** Share of a future's value blocked for this buy. */
  marginRate?: number;
}

/** A sell matched against the average cost of the position it reduced. */
type ClosedTrade = PaperClosedTradeDto;

interface OpenPosition {
  quantity: number;
  cost: number;
  /** What the buys blocked, before charges; only differs from cost for a future. */
  margin: number;
  buyCharges: number;
  origin: string;
  strategy: string;
  openedAt: string;
  stopLoss?: number;
  targetPrice?: number;
  /** Money the entry stops put at risk; unknown once any buy came without one. */
  risk?: number;
}

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

const EXIT_LABELS: Record<string, string> = {
  AI_TARGET_BOOKED: 'Target booked',
  AI_TRAILING_SL_HIT: 'Trailing stop',
  AI_STOP_LOSS_HIT: 'Stop loss',
  STRATEGY_EXIT: 'Strategy exit',
  EXPIRY_SQUARE_OFF: 'Expiry square-off',
  INTRADAY_SQUARE_OFF: 'Intraday square-off',
  MARGIN_SHORTFALL: 'Margin shortfall',
  MANUAL_CLOSE: 'Closed by you',
};

function instrumentOf(symbol: string): string {
  if (/-(CE|PE)$/.test(symbol)) return 'Index option';
  return /-FUT$/.test(symbol) ? 'Index future' : 'Stock';
}

function closedTrades(fills: PerformanceFill[]): ClosedTrade[] {
  const open = new Map<string, OpenPosition>();
  const closed: ClosedTrade[] = [];
  for (const fill of fills) {
    const held = open.get(fill.symbol);
    if (fill.side === 'BUY') {
      const origin = fill.origin === 'AUTO' ? 'Auto-trade' : 'Manual';
      // Adding to a position keeps the label of the order that opened it.
      const position = held ?? { quantity: 0, cost: 0, margin: 0, buyCharges: 0, risk: 0, origin, strategy: fill.strategy ?? origin, openedAt: fill.filledAt };
      position.quantity += fill.quantity;
      position.cost += fill.price * fill.quantity;
      position.margin += fill.price * fill.quantity * (fill.marginRate ?? FUTURE_MARGIN_RATE);
      position.buyCharges += fill.charges;
      position.risk =
        position.risk !== undefined && fill.initialStop && fill.initialStop < fill.price
          ? position.risk + (fill.price - fill.initialStop) * fill.quantity
          : undefined;
      position.stopLoss = fill.stopLoss;
      position.targetPrice = fill.targetPrice;
      open.set(fill.symbol, position);
      continue;
    }
    if (!held) continue;
    const quantity = Math.min(fill.quantity, held.quantity);
    const share = quantity / held.quantity;
    const cost = held.cost * share;
    const buyCharges = held.buyCharges * share;
    const charges = buyCharges + fill.charges;
    const entryPrice = cost / quantity;
    const risk = held.risk === undefined ? undefined : held.risk * share;
    closed.push({
      symbol: fill.symbol,
      quantity,
      entryPrice: round2(entryPrice),
      exitPrice: fill.price,
      invested: investedValue(fill.symbol, quantity, entryPrice, held.margin / held.cost),
      grossPnl: round2(fill.price * quantity - cost),
      openedAt: held.openedAt,
      netPnl: round2(fill.price * quantity - cost - charges),
      charges: round2(charges),
      closedAt: fill.filledAt,
      instrument: instrumentOf(fill.symbol),
      origin: held.origin,
      strategy: held.strategy,
      stopLoss: held.stopLoss,
      targetPrice: held.targetPrice,
      rMultiple: risk ? round2((fill.price * quantity - cost - charges) / risk) : undefined,
      exit: EXIT_LABELS[fill.exitReason ?? ''] ?? 'Sold by you',
    });
    held.quantity -= quantity;
    held.cost -= cost;
    held.buyCharges -= buyCharges;
    if (held.risk !== undefined && risk !== undefined) held.risk -= risk;
    if (held.quantity <= 0) open.delete(fill.symbol);
  }
  return closed;
}

function summarise(trades: ClosedTrade[]): PaperPerformanceSummaryDto {
  const wins = trades.filter((t) => t.netPnl > 0);
  const losses = trades.filter((t) => t.netPnl <= 0);
  const sum = (list: ClosedTrade[]) => round2(list.reduce((total, t) => total + t.netPnl, 0));
  const won = sum(wins);
  const lost = Math.abs(sum(losses));
  const netPnl = sum(trades);
  return {
    trades: trades.length,
    wins: wins.length,
    losses: losses.length,
    winRate: trades.length ? round2((wins.length / trades.length) * 100) : 0,
    netPnl,
    avgWin: wins.length ? round2(won / wins.length) : 0,
    avgLoss: losses.length ? round2(-lost / losses.length) : 0,
    profitFactor: lost > 0 ? round2(won / lost) : null,
    expectancy: trades.length ? round2(netPnl / trades.length) : 0,
    charges: round2(trades.reduce((total, t) => total + t.charges, 0)),
  };
}

function groupBy(trades: ClosedTrade[], key: 'instrument' | 'origin' | 'strategy' | 'exit'): PaperPerformanceGroupDto[] {
  const groups = new Map<string, ClosedTrade[]>();
  for (const trade of trades) groups.set(trade[key], [...(groups.get(trade[key]) ?? []), trade]);
  return [...groups]
    .map(([name, list]) => ({ key: name, ...summarise(list) }))
    .sort((a, b) => b.netPnl - a.netPnl);
}

/** Results of closed simulated trades only, after charges. Open positions are not counted. */
export function summarisePerformance(fills: PerformanceFill[], initialBalance: number): PaperPerformanceDto {
  const trades = closedTrades(fills);
  let total = 0;
  let peak = 0;
  let maxDrawdown = 0;
  const equityCurve = trades.map((t) => {
    total = round2(total + t.netPnl);
    peak = Math.max(peak, total);
    maxDrawdown = round2(Math.max(maxDrawdown, peak - total));
    return { at: t.closedAt, netPnl: total };
  });
  return {
    label: 'SIMULATED',
    overall: summarise(trades),
    maxDrawdown,
    maxDrawdownPercent: initialBalance > 0 ? round2((maxDrawdown / initialBalance) * 100) : 0,
    equityCurve,
    trades,
    byStrategy: groupBy(trades, 'strategy'),
    byOrigin: groupBy(trades, 'origin'),
    byInstrument: groupBy(trades, 'instrument'),
    byExit: groupBy(trades, 'exit'),
  };
}
