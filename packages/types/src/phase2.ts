import type { MarketCandleDto } from './trading';
import { DataFreshness, OptionType, SetupDirection } from './trading';

export enum LogicalOperator {
  AND = 'AND',
  OR = 'OR',
}

export interface ScannerCondition {
  field: 'lastPrice' | 'changePercent' | 'rsi14' | 'volumeRatio';
  op: 'GT' | 'LT' | 'GTE' | 'LTE';
  value: number;
}

export interface ScannerDefinitionDto {
  id: string;
  name: string;
  universe: string;
  operator: LogicalOperator;
  conditions: ScannerCondition[];
  version: number;
  /** Notify after the close when a new symbol starts matching. */
  alertEnabled?: boolean;
  createdAt: string;
}

export interface ScannerResultItem {
  symbol: string;
  lastPrice: number;
  changePercent: number;
  rsi14: number;
  volumeRatio: number;
}

export interface ScannerRunDto {
  id: string;
  scannerId: string;
  status: 'COMPLETED' | 'RUNNING' | 'FAILED';
  freshness: DataFreshness;
  label?: string;
  source: string;
  results: ScannerResultItem[];
  executedAt: string;
}

export interface OptionGreeks {
  delta: number;
  gamma: number;
  theta: number;
  vega: number;
  source: string;
  calculatedAt: string;
}

export interface OptionLegQuote {
  ltp: number;
  /** Premium change from the previous close; only exchange chains have it. */
  changePercent?: number;
  bid: number;
  ask: number;
  oi: number;
  changeInOi: number;
  volume: number;
  iv: number;
  greeks: OptionGreeks;
}

export interface OptionStrikeRow {
  strike: number;
  ce?: OptionLegQuote;
  pe?: OptionLegQuote;
}

export interface OptionOiRow {
  strike: number;
  ceOi: number;
  peOi: number;
  totalOi: number;
  ceChangeOiPercent: number;
  peChangeOiPercent: number;
}

export interface OptionChainAnalytics {
  /** Highest put-OI strikes at/below spot, strongest first. */
  support: number[];
  /** Highest call-OI strikes at/above spot, strongest first. */
  resistance: number[];
  mostActiveOi: OptionOiRow[];
  totalCeOi: number;
  totalPeOi: number;
}

export interface OptionChainSnapshotDto {
  /** Origin label; 'SIMULATED' for synthetic chains (Phase 2 D4). */
  label?: string;
  underlying: string;
  spotPrice: number;
  lotSize?: number;
  expiry: string;
  expiries?: string[];
  analytics?: OptionChainAnalytics;
  pcr: number;
  maxPain: number;
  freshness: DataFreshness;
  source: string;
  timestamp: string;
  strikes: OptionStrikeRow[];
}

export interface PayoffLegInput {
  optionType: OptionType;
  side: SetupDirection;
  strike: number;
  premium: number;
  lots: number;
  lotSize: number;
}

export interface StrategyPayoffResponse {
  points: Array<{ spot: number; pnl: number }>;
  breakevens: number[];
  maxProfit: number | 'UNLIMITED';
  maxLoss: number | 'UNLIMITED';
  netPremium: number;
  /** Explicit risk warnings, e.g. undefined/unlimited-risk structures. */
  warnings?: string[];
}

export interface OptionContractDto {
  underlying: string;
  symbol: string;
  expiry: string;
  strike: number;
  optionType: OptionType;
  lotSize: number;
  daysToExpiry: number;
  isWeekly: boolean;
}

export interface OptionContractsResponse {
  underlying: string;
  expiries: string[];
  contracts: OptionContractDto[];
  source: string;
  timestamp: string;
}

export interface OptionContractQuoteDto {
  underlying: string;
  symbol: string;
  strike: number;
  optionType: OptionType;
  expiry: string;
  lotSize: number;
  ltp: number;
  change: number;
  changePercent: number;
  bid: number;
  ask: number;
  oi: number;
  volume: number;
  iv: number;
  underlyingSpot: number;
  freshness: DataFreshness;
  source: string;
  timestamp: string;
}

export interface AssistantCitation {
  source: string;
  refId?: string;
  timestamp: string;
}

export interface AssistantMessageDto {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  citations: AssistantCitation[];
  createdAt: string;
}

export interface AssistantConversationDto {
  id: string;
  title: string;
  messages: AssistantMessageDto[];
  updatedAt: string;
}

export interface NewsArticleDto {
  id: string;
  title: string;
  summary: string;
  source: string;
  sentiment: 'POSITIVE' | 'NEUTRAL' | 'NEGATIVE';
  instrumentTags: string[];
  publishedAt: string;
  category?: 'MARKETS' | 'COMPANY' | 'ECONOMY' | 'IPO';
}

export interface MarketEventDto {
  id: string;
  title: string;
  eventType: 'EARNINGS' | 'ECONOMIC' | 'EXPIRY' | 'CORPORATE_ACTION';
  symbol?: string;
  scheduledAt: string;
  source: string;
}

export interface HoldingDto {
  id: string;
  symbol: string;
  sector: string;
  quantity: number;
  averageCost: number;
  currentPrice: number;
  marketValue: number;
  unrealizedPnl: number;
}

export interface PortfolioDto {
  id: string;
  name: string;
  source: string;
  holdings: HoldingDto[];
  totalValue: number;
  totalUnrealizedPnl: number;
  totalInvested?: number;
  totalPnlPercent?: number;
  dayReturn?: number;
  dayReturnPercent?: number;
  /** Oldest holding price timestamp; absent when prices were only user-entered. */
  pricesAsOf?: string;
  pricesStale?: boolean;
}

export interface PortfolioRefreshResult {
  portfolio: PortfolioDto;
  updated: string[];
  failed: string[];
  source: string;
}

export interface PortfolioHealthDto {
  portfolioId: string;
  diversificationScore: number;
  topHoldingWeightPercent: number;
  sectorWeights: Array<{ sector: string; weightPercent: number }>;
  warnings: string[];
  /** 0-10 overall health score. */
  score?: number;
  label?: 'Healthy' | 'Needs attention' | 'At risk' | 'Empty';
}

export interface SubscriptionPlanDto {
  code: 'FREE' | 'PREMIUM' | 'PRO';
  name: string;
  monthlyInr: number;
  annualInr: number;
  features: string[];
}

export interface UserSubscriptionDto {
  planCode: 'FREE' | 'PREMIUM' | 'PRO';
  status: 'ACTIVE' | 'CANCELLED' | 'PAST_DUE';
  billingPeriod: 'MONTHLY' | 'ANNUAL';
  validUntil?: string;
}

/** What is left of a paid period, and how much of it has gone; null when the plan has no end date. */
export function planTimeLeft(validUntil: string | undefined, billingPeriod: 'MONTHLY' | 'ANNUAL', now = new Date()): { days: number; hours: number; usedPct: number } | null {
  if (!validUntil) return null;
  const period = (billingPeriod === 'ANNUAL' ? 365 : 30) * 86_400_000;
  const left = Math.max(0, new Date(validUntil).getTime() - now.getTime());
  return {
    days: Math.floor(left / 86_400_000),
    hours: Math.floor((left % 86_400_000) / 3_600_000),
    usedPct: Math.min(100, Math.max(0, Math.round((1 - left / period) * 100))),
  };
}

export type ScreenerTier = 'FREE' | 'PREMIUM';
export type ScreenerGroup = 'SIGNAL' | 'GROWTH';

export interface PresetScreenerDto {
  id: string;
  name: string;
  group: ScreenerGroup;
  tier: ScreenerTier;
  description: string;
  stockCount: number;
  locked: boolean;
  /** False for presets whose inputs are not connected (Phase 2 D1); such presets return no numbers. */
  available: boolean;
  reason?: string;
}

export interface PresetScreenerRow {
  symbol: string;
  lastPrice: number;
  changePercent: number;
  metric: string;
}

export interface PresetScreenerRunDto {
  screener: PresetScreenerDto;
  freshness: DataFreshness;
  label?: string;
  source: string;
  asOf: string;
  results: PresetScreenerRow[];
  /** Symbols left out because their bars were missing, too short, or split-suspected. */
  skipped?: number;
}

export interface MutualFundDto {
  schemeCode: string;
  name: string;
  amc: string;
  category: string;
  nav: number;
  navChangePercent: number;
  expenseRatio: number;
  aumCr: number;
  return1y: number;
  return3y: number;
  categoryReturn3y: number;
  managerTenureYears: number;
  score: number;
  redFlags: string[];
}

export interface MfHoldingDto {
  id: string;
  fund: MutualFundDto;
  units: number;
  avgNav: number;
  invested: number;
  currentValue: number;
  gain: number;
  gainPercent: number;
  dayChange: number;
}

export interface MfPortfolioDto {
  holdings: MfHoldingDto[];
  currentValue: number;
  invested: number;
  dayReturn: number;
  dayReturnPercent: number;
  /** Value-weighted fund score, 0-10. */
  score: number;
  redFlags: Array<{ schemeCode: string; fundName: string; flag: string }>;
  navAsOf: string;
  source: string;
}

export interface IpoDto {
  id: string;
  company: string;
  symbol: string;
  segment: 'MAINBOARD' | 'SME';
  status: 'UPCOMING' | 'OPEN' | 'CLOSED';
  openDate: string;
  closeDate: string;
  listingDate: string;
  priceBandLow: number;
  priceBandHigh: number;
  lotSize: number;
  issueSizeCr: number;
  minInvestment: number;
  subscriptionTimes?: number;
  source: string;
}

export interface QuarterlyResultDto {
  id: string;
  symbol: string;
  company: string;
  quarter: string;
  resultDate: string;
  status: 'UPCOMING' | 'DECLARED';
  /** Present only once declared. */
  revenueCr?: number;
  patCr?: number;
  revenueYoYPercent?: number;
  patYoYPercent?: number;
  verdict?: 'BEAT' | 'INLINE' | 'MISS';
  source: string;
}

export interface AcademyLessonDto {
  id: string;
  title: string;
  minutes: number;
  body: string[];
  quiz?: { question: string; options: string[]; answerIndex: number };
  completed: boolean;
}

export interface AcademyCourseDto {
  id: string;
  title: string;
  level: 'BEGINNER' | 'INTERMEDIATE' | 'ADVANCED';
  description: string;
  lessons: AcademyLessonDto[];
  completedLessons: number;
  totalLessons: number;
  progressPercent: number;
}

export interface QuizAnswerResult {
  correct: boolean;
  correctIndex: number;
  course: AcademyCourseDto;
}

export type MarketMood = 'BULLISH' | 'BEARISH' | 'SIDEWAYS' | 'UNKNOWN';

export interface PriorityItemDto {
  id: string;
  title: string;
  detail: string;
  /** App route to open when tapped, e.g. /portfolio. */
  route: string;
  done: boolean;
}

export interface HomeSummaryDto {
  mood: MarketMood;
  moodReason: string;
  buzz: Array<{ symbol: string; lastPrice: number; changePercent: number; direction: 'UP' | 'DOWN' }>;
  priorities: PriorityItemDto[];
  prioritiesCompletePercent: number;
  freshness: DataFreshness;
  source: string;
  timestamp: string;
}

export type ComeBackSide = 'CE' | 'PE';
/** A: cleared the five-day level; B: the previous day's; C: only the opening range. */
export type ComeBackTier = 'A' | 'B' | 'C';

export interface ComeBackLevels {
  orbHigh: number;
  orbLow: number;
  dayHigh: number;
  dayLow: number;
  prevDayHigh: number | null;
  prevDayLow: number | null;
  fiveDayHigh: number | null;
  fiveDayLow: number | null;
}

export interface ComeBackSignals {
  orb: { side: ComeBackSide; tier: ComeBackTier } | null;
  range: { side: ComeBackSide } | null;
}

export interface ComeBackLogEntry {
  time: string;
  close: number;
  orb: ComeBackSide | null;
  tier: ComeBackTier | null;
  range: ComeBackSide | null;
  sideways: boolean;
  efficiency: number;
  barFlips: number;
}

export interface ComeBackLeg {
  label: 'ITM1' | 'ATM' | 'OTM1';
  strike: number;
  optionType: OptionType;
  ltp: number;
  stopLoss: number;
  target: number;
}

export interface ComeBackIndexDto {
  underlying: string;
  spot: number;
  pcr: number | null;
  expiry: string;
  lotSize: number;
  minRange: number;
  /** The contract prices come from the live exchange chain, not a model. */
  live: boolean;
  sessionDate: string | null;
  barTime: string | null;
  levels: ComeBackLevels | null;
  signals: ComeBackSignals;
  efficiency: number;
  barFlips: number;
  sideways: boolean;
  log: ComeBackLogEntry[];
  legs: Record<ComeBackSide, ComeBackLeg[]>;
}

export interface ComeBackScanDto {
  evaluatedAt: string;
  indices: ComeBackIndexDto[];
}

export type LongTermZone = 'NEAR_HIGH' | 'PULLBACK' | 'BELOW_AVERAGE';

/** Measured from daily prices only; no company fundamentals. Percentages are in percent. */
export interface LongTermMetrics {
  lastPrice: number;
  return1y: number;
  /** Null with under two years of history. */
  cagr: number | null;
  years: number;
  high52: number;
  offHigh: number;
  /** Distance from the 200-day average. */
  aboveAverage: number;
  volatility: number;
  maxDrawdown: number;
  /** 0-100: trend, growth, steadiness and drawdown, 25 each. */
  score: number;
  parts: { trend: number; growth: number; steadiness: number; drawdown: number };
  zone: LongTermZone;
}

export interface LongTermPickDto extends LongTermMetrics {
  symbol: string;
  name: string;
  sector: string;
  nifty50: boolean;
  /** Null when the index lists could not be read. */
  capBand: CapBand | null;
}

export type CapBand = 'LARGE' | 'MID' | 'SMALL';

export interface LongTermPicksDto {
  asOf: string;
  source: string;
  label?: string;
  picks: LongTermPickDto[];
  /** Stocks left out for short or suspect history. */
  skipped: number;
}

/** A stock that ranked in the top ten at one day's close. */
export interface LongTermRecordDto {
  /** IST trading date, YYYY-MM-DD. */
  day: string;
  symbol: string;
  name: string;
  score: number;
  price: number;
  /** Null when the stock has no price in the latest scan. */
  priceNow: number | null;
  changePercent: number | null;
}

export interface OptionMoverDto {
  /** Paper contract symbol, e.g. NIFTY-20270105-25250-CE. */
  symbol: string;
  underlying: string;
  lastPrice: number;
  changePercent: number;
}

/** Today's premium of one option contract, built from the prices NSE samples every few seconds. */
export interface OptionChartDto {
  symbol: string;
  underlying: string;
  previousClose: number | null;
  candles: MarketCandleDto[];
  source: string;
}

export interface OptionMoversDto {
  gainers: OptionMoverDto[];
  losers: OptionMoverDto[];
}
