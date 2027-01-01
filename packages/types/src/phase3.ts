import { DataFreshness, SetupDirection } from './trading';

export type PaperInstrument = 'STOCKS' | 'INDEX_OPTIONS' | 'INDEX_FUTURES';

export interface PaperAccountDto {
  /** What the auto-trade loop may buy. */
  autoInstruments?: PaperInstrument[];
  autoSizing?: 'BALANCE' | 'RISK';
  /** Auto-trade runs from the server. */
  autoTrade?: boolean;
  /** Auto buys wait for approval. */
  approvalRequired?: boolean;
  /** Watch a setup that fails only on price. */
  priceWait?: PriceWaitMode;
  /** Percent either side of the entry, for RANGE. */
  priceWaitBand?: number;
  indexDesk?: IndexDeskSettings;
  comeBackDesk?: ComeBackDeskSettings;
  id: string;
  name: string;
  initialBalance: number;
  cashBalance: number;
  totalChargesPaid: number;
  realizedPnl: number;
  label: 'SIMULATED';
  createdAt: string;
}

/** Why the AI bought, saved at the moment of the buy. */
export interface PaperEntryReason {
  strategy: string;
  score?: number;
  timeframe?: string;
  points: string[];
  /** Index level when an option or future was bought. */
  underlying?: string;
  underlyingPrice?: number;
}

export interface PaperOrderDto {
  /** A stop order waits until the price reaches this: a buy from below, a sell from above. */
  triggerPrice?: number;
  id: string;
  accountId: string;
  symbol: string;
  side: SetupDirection;
  orderType: 'MARKET' | 'LIMIT';
  quantity: number;
  requestedPrice: number;
  fillPrice?: number;
  slippage: number;
  /** Set only on a partial fill; quantity is what traded. */
  requestedQuantity?: number;
  product?: 'NRML' | 'MIS';
  /** When a waiting limit order traded. */
  filledAt?: string;
  charges: number;
  stopLoss?: number;
  targetPrice?: number;
  trailTarget?: number;
  trailingSl?: boolean;
  exitReason?: string;
  why?: PaperEntryReason;
  /** Where the order came from: a strategy name, 'Pasted tip', 'Auto-trade' or 'Manual'. */
  source?: string;
  status: 'FILLED' | 'PENDING' | 'CANCELLED' | 'REJECTED' | 'PARTIALLY_FILLED';
  /** Why the server cancelled it; absent when the owner did. */
  cancelReason?: string;
  label: 'SIMULATED';
  createdAt: string;
}

/** What a portfolio has used of the owner's limits today, counted the way the server enforces them. */
export interface PaperLimitUseDto {
  autoTrades: number;
  openPositions: number;
  /** Losses booked by today's sells; gains do not offset it. */
  realisedLoss: number;
}

export interface PaperPositionDto {
  product?: 'NRML' | 'MIS';
  symbol: string;
  quantity: number;
  averagePrice: number;
  realizedPnl: number;
  /** Share of the value blocked, for an open future. */
  marginRate?: number;
  /** Server price and value, sent for open option and future positions. */
  lastPrice?: number;
  marketValue?: number;
}

export interface ReplayBar {
  timestamp: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface ReplaySessionDto {
  id: string;
  symbol: string;
  timeframe: string;
  state: 'PAUSED' | 'PLAYING' | 'COMPLETED';
  cursorIndex: number;
  totalBars: number;
  currentBar?: ReplayBar;
  freshness: DataFreshness;
}

export interface BacktestResultDto {
  id: string;
  strategyName: string;
  symbol: string;
  timeframe: string;
  totalReturnPercent: number;
  maxDrawdownPercent: number;
  winRatePercent: number;
  tradeCount: number;
  transactionCostPerTrade: number;
  label: 'HISTORICAL_SIMULATION';
  disclaimer: string;
  createdAt: string;
}

export interface BacktestTradeDto {
  entryTime: string;
  exitTime: string;
  side: SetupDirection;
  entryPrice: number;
  exitPrice: number;
  netPnl: number;
}

export interface CoachWeeklyReviewDto {
  periodStart: string;
  periodEnd: string;
  totalTrades: number;
  winRatePercent: number;
  netPnl: number;
  observations: string[];
  disclaimer: string;
}

export interface UserGoalDto {
  id: string;
  title: string;
  targetMetric: string;
  completed: boolean;
  createdAt: string;
}

export interface AdvancedAlertCondition {
  conditionType: 'PRICE_ABOVE' | 'PRICE_BELOW';
  targetValue: number;
}

export interface AdvancedAlertRuleItem {
  id: string;
  symbol: string;
  logic: 'AND' | 'OR';
  conditions: AdvancedAlertCondition[];
  cooldownMinutes: number;
  isActive: boolean;
  triggeredAt?: string;
  createdAt: string;
}

export interface StressScenarioDto {
  code: string;
  name: string;
  description: string;
  marketShockPercent: number;
  sectorShocks?: Record<string, number>;
}

export interface StressScenarioResultDto {
  portfolioId: string;
  scenario: string;
  currentValue: number;
  projectedValue: number;
  projectedImpact: number;
  projectedImpactPercent: number;
  note: string;
}

export interface AutoTradeResult {
  scanned: number;
  exits: { checked: number; updatedStops: number; closed: number };
  entered: Array<{ symbol: string; quantity: number; fillPrice: number; stopLoss: number; targetPrice: number; score: number }>;
  skipped: Array<{ symbol: string; reason: string }>;
}

/** The breakout desk's own switches. Zero means no limit for capitalCap and dailyLossLimit. */
export interface ComeBackDeskSettings {
  /** MANUAL: the owner places each buy. ASK: each leg waits for approval. AUTO: bought at once. */
  mode: 'MANUAL' | 'ASK' | 'AUTO';
  /** Shared equally between the three legs of a signal. */
  budget: number;
  capitalCap: number;
  maxSignalsPerDay: number;
  /** No more automatic buying once today's closed desk trades have lost this much. */
  dailyLossLimit: number;
  /** When a leg is sold at its target, the stop of the others in profit moves up to their buy price. */
  moveToCost: boolean;
  indices: string[];
  /** Which signals automatic buying uses: 'orb' (breakout), 'range' (range move). */
  strategies: string[];
  /** A breakout must also clear nothing more (TIERED), the previous day's level (DAY) or the 5-day level (FIVE_DAY). */
  confirmation: 'TIERED' | 'DAY' | 'FIVE_DAY';
  /** Stop-loss this percent below the option price. */
  stopPct: number;
  /** Target this many times the risk above the option price. */
  targetR: number;
  /** False stops automatic buying of a contract on the day it expires. */
  expiryDayTrades: boolean;
  /** No automatic buying from this IST time (HH:MM). */
  entryCutoff: string;
  /** What the desk holds is sold from this IST time (HH:MM, 15:15 at the latest). */
  squareOff: string;
  /** Minutes to wait after an exit before buying the same side of that index again; 0 is no wait. */
  reentryMinutes: number;
  /** The same for the opposite side. */
  flipMinutes: number;
  /** Most legs held at once; 0 is no limit. */
  maxOpenLegs: number;
}

export interface LiveHoldingDto {
  symbol: string;
  exchange: string;
  kind: 'HOLDING' | 'POSITION';
  quantity: number;
  /** Bought but not yet delivered; Upstox does not say whether `quantity` includes it. */
  t1Quantity: number;
  averagePrice: number | null;
  lastPrice: number | null;
  pnl: number | null;
  /** Average price times quantity; null for a short or closed position. */
  invested: number | null;
  /** Estimated taxes and exchange fees of the buy and of selling now; brokerage is not included. */
  charges: number | null;
  netPnl: number | null;
  /** Selling at this price pays for the buy and both sets of taxes. */
  breakEven: number | null;
}

export interface LiveHoldingsDto {
  connected: boolean;
  /** Null when not connected or Upstox could not be read. */
  holdings: LiveHoldingDto[] | null;
}

export interface UpstoxStatusDto {
  /** This user may enter or change the app keys. */
  canSave: boolean;
  /** Start and end of the key saved in the app; null when none is saved or it is not yours. */
  keyHint: string | null;
  redirectUri: string | null;
  /** The app keys, redirect address and owner are set on the server. */
  configured: boolean;
  /** This user is the owner who may connect. */
  allowed: boolean;
  connected: boolean;
  expiresAt: string | null;
}

/** True when a chain's prices came from an exchange or broker feed, not a model. */
export function isLiveChain(source: string | undefined): boolean {
  return source === 'NSE_LIVE_OPTION_CHAIN' || source === 'UPSTOX_LIVE_OPTION_CHAIN';
}

export interface SentimentFactorDto {
  key: 'average' | 'ema' | 'day' | 'pcr' | 'breadth';
  weight: number;
  /** The reading itself: a percentage, except the PCR ratio. Null when not known. */
  value: number | null;
  /** Between -weight and +weight. */
  score: number | null;
}

export interface SentimentIndexDto {
  underlying: string;
  score: number;
  label: string;
  factors: SentimentFactorDto[];
  /** The last 5-minute bar read. */
  barTime: string | null;
  price: number | null;
  dayChangePct: number | null;
  /** 14-bar ATR of the 5-minute bars, in points and as a percent of the price. */
  atr: number | null;
  atrPct: number | null;
  volatility: 'QUIET' | 'NORMAL' | 'HIGH' | null;
  /** Calendar days to the nearest option expiry; 0 on the day itself. */
  daysToExpiry: number | null;
  /** Strikes holding the most put and call open interest; only from a live option chain. */
  support: number | null;
  resistance: number | null;
}

export interface SentimentDto {
  evaluatedAt: string;
  indices: SentimentIndexDto[];
  /** Shares up and down on the day; both zero when the overview could not be read. */
  advances: number;
  declines: number;
}

/** One 5-minute bar of one index as the index option desk saw it. */
export interface ZthScanRowDto {
  underlying: string;
  barTime: string;
  signal: boolean;
  reason: string;
  spot: number;
  pcr: number | null;
}

/** The index option desk's own switches. Zero means no limit for capitalCap and lossStop. */
/** Stop and target for an index desk buy at `entry`. A wall reversal may have its own stop percent. */
export function indexDeskLevels(
  entry: number,
  module: string,
  desk: { stopPct: number; targetPct: number; trapStopPct?: number },
): { stopLoss: number; targetPrice: number } {
  const stopPct = module === 'TRAP' && desk.trapStopPct ? desk.trapStopPct : desk.stopPct;
  const price = (pct: number) => Math.round(entry * (100 + pct)) / 100;
  return { stopLoss: price(-stopPct), targetPrice: price(desk.targetPct) };
}

/** How to buy at `at` when the option is at `ltp`: now, on a dip (limit) or on a breakout (trigger). */
export function indexDeskEntry(ltp: number, at: number | undefined): { orderType: 'MARKET' | 'LIMIT'; requestedPrice: number; triggerPrice?: number } {
  if (!at || at === ltp) return { orderType: 'MARKET', requestedPrice: ltp };
  return at < ltp ? { orderType: 'LIMIT', requestedPrice: at } : { orderType: 'MARKET', requestedPrice: at, triggerPrice: at };
}

export interface IndexDeskSettings {
  /** Stop percent for the wall reversal; 0 uses stopPct. */
  trapStopPct: number;
  /** MANUAL: the owner places each buy. ASK: each one waits for approval. AUTO: bought at once. */
  mode: 'MANUAL' | 'ASK' | 'AUTO';
  amountPerTrade: number;
  capitalCap: number;
  maxTradesPerDay: number;
  stopPct: number;
  targetPct: number;
  /** Percent of the lots sold a third, and two thirds, of the way to the target. Zero holds them. */
  t1SellPct: number;
  t2SellPct: number;
  indices: string[];
  /** Stops buying once the desk's closed trades have lost this much. */
  lossStop: number;
  /** Which setup modules may buy: SQUEEZE, TRAP (wall reversal), GAMMA (afternoon breakout). */
  modules: string[];
  /** Most lots on a contract that expires today. */
  expiryDayMaxLots: number;
  /** False stops automatic buying of a contract on the day it expires. */
  expiryDayTrades: boolean;
  /** No automatic buy may leave the portfolio's cash below this. */
  capitalFloor: number;
}

export type PriceWaitMode = 'OFF' | 'RANGE' | 'FIXED';

/** A setup waiting for its price. low and high equal entry when the price is fixed. */
export interface PaperWaitingDto {
  id: string;
  symbol: string;
  entry: number;
  low: number;
  high: number;
  stopLoss: number;
  target: number;
  createdAt: string;
}

export interface PaperProposalDto {
  id: string;
  symbol: string;
  quantity: number;
  price: number;
  stopLoss?: number;
  targetPrice?: number;
  createdAt: string;
}

/** What an order of a given size and price would take, by the same maths that charges it. */
export interface OrderEstimateDto {
  /** True when a buy blocks margin instead of paying the full value. */
  margin: boolean;
  buy: { charges: number; cash: number };
  sell: { charges: number; cash: number };
}
