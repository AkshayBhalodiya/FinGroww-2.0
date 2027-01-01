export enum InstrumentType {
  EQUITY = 'EQUITY',
  INDEX = 'INDEX',
  OPTIDX = 'OPTIDX',
  OPTSTK = 'OPTSTK',
  FUTIDX = 'FUTIDX',
  FUTSTK = 'FUTSTK',
}

export enum OptionType {
  CE = 'CE',
  PE = 'PE',
}

export enum DataFreshness {
  LIVE = 'LIVE',
  DELAYED = 'DELAYED',
  HISTORICAL = 'HISTORICAL',
  SIMULATED = 'SIMULATED',
  STALE = 'STALE',
}

export enum CandleInterval {
  M1 = '1m',
  M3 = '3m',
  M5 = '5m',
  M15 = '15m',
  H1 = '1h',
  D1 = '1d',
}

export interface MarketCandleDto {
  instrumentId: string;
  interval: CandleInterval;
  openTime: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  source: string;
  isClosed: boolean;
}

export enum SetupCategory {
  STOCKS = 'STOCKS',
  INDEX_OPTIONS = 'INDEX_OPTIONS',
  STOCK_OPTIONS = 'STOCK_OPTIONS',
  SWING = 'SWING',
  POSITIONAL = 'POSITIONAL',
}

export enum SetupDirection {
  BUY = 'BUY',
  SELL = 'SELL',
}

export enum SetupStatus {
  DRAFT = 'DRAFT',
  ACTIVE = 'ACTIVE',
  TRIGGERED = 'TRIGGERED',
  INVALIDATED = 'INVALIDATED',
  TARGET_1_REACHED = 'TARGET_1_REACHED',
  TARGET_2_REACHED = 'TARGET_2_REACHED',
  TARGET_3_REACHED = 'TARGET_3_REACHED',
  STOP_REACHED = 'STOP_REACHED',
  EXPIRED = 'EXPIRED',
  CANCELLED = 'CANCELLED',
}

export enum TradeMode {
  TRACKING = 'TRACKING',
  PAPER = 'PAPER',
  LIVE_MANUAL = 'LIVE_MANUAL',
}

export enum TradeStatus {
  PENDING = 'PENDING',
  ACTIVE = 'ACTIVE',
  CLOSED = 'CLOSED',
  EXPIRED = 'EXPIRED',
  CANCELLED = 'CANCELLED',
}

export enum AlertConditionType {
  PRICE_ABOVE = 'PRICE_ABOVE',
  PRICE_BELOW = 'PRICE_BELOW',
  PERCENT_MOVE = 'PERCENT_MOVE',
}

export interface UserPreferencesDto {
  tradingStyle: string;
  preferredInstruments: string[];
  preferredIndices: string[];
  experienceLevel: string;
  notificationsEnabled: boolean;
  defaultProduct: 'NRML' | 'MIS';
  confirmBeforeOrder: boolean;
  soundEnabled: boolean;
  /** Your own market orders fill at the last price while NSE is closed. */
  afterHoursOrders: boolean;
  /** Sells a paper future once cash and margin less its loss no longer cover the margin needed. */
  closeOnShortfall?: boolean;
  /** Largest value of one paper buy; unset has no limit. */
  maxOrderValue?: number | null;
  /** Percent of an index future's value blocked as margin, 10 to 100; unset means 15. */
  futureMarginPct?: number | null;
  /** IST time, HH:MM from 09:30 to 15:20, for the intraday square-off; unset means 15:20. */
  intradaySquareOff?: string | null;
  mutedAlerts: string[];
  /** null or absent: the built-in rate applies. */
  brokeragePerOrder?: number | null;
  slippagePct?: number | null;
  /** ITEMISED charges each tax and exchange fee; unset or FLAT uses one rate per instrument. */
  chargesModel?: 'FLAT' | 'ITEMISED' | null;
  /** Slippage for options; unset uses slippagePct. */
  optionSlippagePct?: number | null;
  dpCharge?: number | null;
  volumeSharePct?: number | null;
  intradayBrokerage?: number | null;
  /** Percent of order value, capped at brokeragePerOrder; unset charges the flat amount. */
  deliveryBrokeragePct?: number | null;
  /** The same for intraday shares and futures, capped at the intraday amount. */
  intradayBrokeragePct?: number | null;
  startingCash?: number | null;
  quietHoursStart?: string;
  quietHoursEnd?: string;
}

export interface InstrumentItem {
  id: string;
  exchange: string;
  symbol: string;
  name: string;
  segment: string;
  instrumentType: InstrumentType;
  lotSize: number;
  tickSize: number;
  expiry?: string;
  strike?: number;
  optionType?: OptionType;
}

export interface MarketIndexItem {
  symbol: string;
  name: string;
  lastPrice: number;
  change: number;
  changePercent: number;
  freshness: DataFreshness;
  source: string;
  timestamp: string;
}

export interface MarketOverviewData {
  indices: MarketIndexItem[];
  breadth: {
    advances: number;
    declines: number;
    unchanged: number;
  };
  gainers: Array<{ symbol: string; lastPrice: number; changePercent: number }>;
  losers: Array<{ symbol: string; lastPrice: number; changePercent: number }>;
  topVolume?: Array<{ symbol: string; lastPrice: number; changePercent: number; volume: number }>;
  topSectors?: Array<{ sector: string; avgChangePercent: number; stockCount: number }>;
  stocks?: Array<{ symbol: string; lastPrice: number; changePercent: number; volume?: number; sector?: string; indices: Array<'NIFTY50' | 'BANKNIFTY' | 'SENSEX' | 'FNO'> }>;
  freshness: DataFreshness;
  source: string;
  timestamp: string;
}

export interface SetupLeg {
  symbol: string;
  optionType?: OptionType;
  strike?: number;
  expiry?: string;
  side: SetupDirection;
  indicativePremium?: number;
  lotSize: number;
  ltp?: number;
  bid?: number;
  ask?: number;
  oi?: number;
  iv?: number;
  volume?: number;
  quoteSource?: string;
  updatedAt?: string;
}

export interface SetupItem {
  id: string;
  symbol: string;
  instrumentType: InstrumentType;
  category: SetupCategory;
  direction: SetupDirection;
  strategyType: string;
  timeframe: string;
  entryZone: { min: number; max: number };
  stopLoss: number;
  targets: number[];
  riskReward: number;
  score: number;
  scoreComponents: Record<string, number>;
  rationale: string[];
  invalidationCondition: string;
  legs?: SetupLeg[];
  status: SetupStatus;
  /** Why the setup closed, and when price activated and closed it. */
  statusReason?: string;
  activatedAt?: string;
  closedAt?: string;
  freshness: DataFreshness;
  source: string;
  validUntil: string;
  ruleVersion: string;
  createdAt: string;
}

export interface ApplySetupRequest {
  mode: TradeMode;
  quantity: number;
  userAcknowledgedRisk: boolean;
  idempotencyKey: string;
}

export interface ApplySetupResponse {
  appliedSetupId: string;
  tradeId: string;
  mode: TradeMode;
  brokerOrderPlaced: false;
  status: TradeStatus;
}

export type SetupOutcomeStatus = 'TARGET_HIT' | 'STOP_HIT' | 'IN_PROGRESS';

export interface SetupOutcomeItem {
  setupId: string;
  symbol: string;
  category: SetupCategory;
  direction: SetupDirection;
  timeframe: string;
  strategyType: string;
  score: number;
  entryPrice: number;
  stopLoss: number;
  target1: number;
  currentPrice: number;
  outcome: SetupOutcomeStatus;
  highestTargetHit: number;
  returnPercent: number;
  evaluatedBars: number;
  publishedAt: string;
}

export interface AccuracyBucket {
  label: string;
  totalSignals: number;
  resolvedSignals: number;
  wins: number;
  losses: number;
  pending: number;
  winRatePercent: number;
  avgReturnPercent: number;
}

export interface IntradayBacktestTrade {
  symbol: string;
  direction: SetupDirection;
  entryTime: string;
  entryPrice: number;
  exitPrice: number;
  stopLoss: number;
  target1: number;
  outcome: 'TARGET_HIT' | 'STOP_HIT' | 'OPEN';
  returnPercent: number;
}

export interface SetupPerformanceReportDto {
  evaluatedAt: string;
  overall: AccuracyBucket;
  intraday: AccuracyBucket;
  swing: AccuracyBucket;
  byCategory: AccuracyBucket[];
  outcomes: SetupOutcomeItem[];
  intradayBacktest: {
    symbolsTested: number;
    timeframe: string;
    lookbackDays: number;
    totalSignals: number;
    wins: number;
    losses: number;
    open: number;
    winRatePercent: number;
    avgReturnPercent: number;
    recentTrades: IntradayBacktestTrade[];
  };
}

export interface RiskSettings {
  capital: number;
  riskPerTradePercent: number;
  dailyLossLimit: number;
  weeklyLossLimit: number;
  maxOpenPositions: number;
  /** No new auto-trade buys while true. */
  autoPaused?: boolean;
  /** Cap on money auto-trade has invested per paper portfolio; 0 means none. */
  autoCapital?: number;
  /** Most auto-trade buys per paper portfolio in one IST day; 0 means no limit. */
  maxAutoTradesPerDay?: number;
}

export interface PositionSizeRequest {
  capital: number;
  riskPercent: number;
  entryPrice: number;
  stopPrice: number;
  instrumentType: InstrumentType;
  lotSize?: number;
  availableCash?: number;
}

export interface PositionSizeResponse {
  riskAmount: number;
  riskPerUnit: number;
  quantity: number;
  estimatedExposure: number;
  estimatedRisk?: number;
  cappedQuantity?: number;
  warnings: string[];
}

export interface RiskRewardRequest {
  entryPrice: number;
  stopPrice: number;
  targetPrice: number;
  direction: SetupDirection;
}

export interface RiskRewardResponse {
  riskPerUnit: number;
  rewardPerUnit: number;
  riskRewardRatio: number;
  valid: boolean;
}

export interface WatchlistItemEntry {
  id: string;
  symbol: string;
  exchange: string;
  notes?: string;
  addedAt: string;
}

export interface WatchlistDto {
  id: string;
  name: string;
  items: WatchlistItemEntry[];
  createdAt: string;
}

export interface TradeItem {
  id: string;
  symbol: string;
  instrumentType: InstrumentType;
  direction: SetupDirection;
  mode: TradeMode;
  status: TradeStatus;
  plannedEntry: number;
  actualEntry?: number;
  stopLoss: number;
  targets: number[];
  quantity: number;
  exitPrice?: number;
  realizedPnl?: number;
  notes?: string;
  setupId?: string;
  brokerOrderPlaced: false;
  createdAt: string;
}

export interface AlertRuleItem {
  id: string;
  symbol: string;
  conditionType: AlertConditionType;
  targetValue: number;
  isActive: boolean;
  triggeredAt?: string;
  createdAt: string;
}

export interface NotificationItem {
  id: string;
  title: string;
  message: string;
  read: boolean;
  createdAt: string;
}

export interface JournalEntryItem {
  id: string;
  tradeId?: string;
  symbol: string;
  direction: SetupDirection;
  entryPrice: number;
  exitPrice?: number;
  quantity: number;
  charges: number;
  netPnl?: number;
  strategyTag?: string;
  emotionTag?: string;
  mistakeTag?: string;
  notes?: string;
  createdAt: string;
}

export interface JournalSummary {
  totalEntries: number;
  closedCount: number;
  wins: number;
  losses: number;
  winRatePercent: number;
  totalNetPnl: number;
  assumptionsNote: string;
}

export interface LiveSafetySettingsDto {
  killSwitch: boolean;
  /** Why the owner turned the kill switch on; only kept while it is on. */
  killReason?: string;
  maxOrderValue: number;
  maxOrdersPerDay: number;
  dailyLossLimit: number;
}

export interface LiveCheckDto {
  id: 'SERVER' | 'BROKER' | 'KILL_SWITCH' | 'SENDING';
  label: string;
  ok: boolean;
  detail?: string;
}

export interface LiveOrderCheckDto {
  /** The order as it would be sent. */
  preview: string;
  estimatedValue: number | null;
  /** The day's profit or loss in Upstox; null when not connected or not readable. */
  todayPnl: number | null;
  /** Why the order is refused. */
  reasons: string[];
  /** Checks that were not run. */
  notes: string[];
}

export interface LiveStatusDto {
  settings: LiveSafetySettingsDto;
  checks: LiveCheckDto[];
  ready: boolean;
}

export interface ActivityItemDto {
  at: string;
  group: 'RADAR' | 'TIPS' | 'ORDERS';
  title: string;
  detail: string;
}
