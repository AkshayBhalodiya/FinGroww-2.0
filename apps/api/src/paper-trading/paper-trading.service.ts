import { AlertCategory, Notification, NotificationDocument } from '../database/schemas/notification.schema';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ClientSession, Model, Types } from 'mongoose';
import { DataFreshness, OptionType, PaperAccountDto, paperSymbolLabel, PAPER_INDICES, PaperProposalDto, PaperWaitingDto, PriceWaitMode, IndexDeskSettings, indexDeskLevels, ComeBackDeskSettings, SetupItem, PaperInstrument, comeBackCooling, comeBackLegLevels, comeBackSignal, PaperOrderDto, PaperLimitUseDto, PaperPositionDto, PaperEntryReason, SetupCategory, OrderEstimateDto, SetupDirection, looksLikeCorporateAction,
  paperExitText,
} from '@atp/types';
import { RealtimeService } from '../realtime/realtime.service';
import { SetupsService } from '../setups/setups.service';
import { availableQuantity, reconcileAccount } from './paper-fill';
import { PaperProposal, PaperProposalDocument } from '../database/schemas/paper-proposal.schema';
import { PaperWaiting, PaperWaitingDocument } from '../database/schemas/paper-waiting.schema';
import { DeskRefusalsService, Refusal } from '../setups/desk-refusals.service';
import { MARKET_DATA_PROVIDER, MarketDataProvider } from '../market-data/market-data.provider';
import { classifyQuoteAge } from '../market-data/quote-freshness';
import { getNseMarketSession, NseMarketSessionStatus } from '../market-data/nse-market-hours';
import { RiskService } from '../risk/risk.service';
import { statutoryCharges } from './charges';
import { istDayStart, realisedLossToday, dueForDayEndExit, isDeskOrder, pastDayEnd, intradayDue, pastSquareOff, SQUARE_OFF_DEFAULT } from './daily-risk';
import {
  MIN_TREND_ADX,
  SHORT_TREND_SMA_DAYS,
  marketTrendGate,
  planEntry,
  planLabEntry,
  planTrailingStop,
  protectiveOrder,
  trendStrength,
} from './auto-trade-rules';
import { PaperAccount, PaperAccountDocument } from '../database/schemas/paper-account.schema';
import { PaperOrder, PaperOrderDocument } from '../database/schemas/paper-order.schema';
import { PaperLedgerEntry, PaperLedgerEntryDocument } from '../database/schemas/paper-ledger-entry.schema';
import {
  contractProblem,
  contractSymbol,
  costRates,
  DEFAULT_VIX,
  dueForExpiryExit,
  expiryDates,
  FUTURE_MARGIN_RATE,
  INDEX_CONTRACTS,
  investedValue,
  istDateOf,
  modelPrice,
  OPTION_STOP,
  OPTION_TARGET,
  parseContract,
  planDerivative,
  Underlying,
} from './derivatives';
import { toTradesCsv, TradeCsvRow } from './paper-csv';
import { MessagingService } from '../messaging/messaging.service';
import { StrategyLabService } from '../strategy/lab/lab.service';
import { LAB_STRATEGIES } from '../strategy/lab/strategies';
import { summarisePerformance } from './paper-performance';
import { Setup, SetupDocument } from '../database/schemas/setup.schema';
import { UserPreference, UserPreferenceDocument } from '../database/schemas/user-preference.schema';
import { JournalService } from '../journal/journal.service';
import { NseOptionChainProvider } from '../options/nse-option-chain.provider';

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

/** Signals use closed daily bars, so a rescan more often than this cannot change much. */
const AUTO_SCAN_MIN_INTERVAL_MS = 15 * 60_000;
const MAX_AUTO_ENTRIES_PER_CYCLE = 5;
/** Only the live scanner's setups are auto-traded; seeded sample setups carry made-up levels. */
const AUTO_TRADE_SETUP_SOURCE = 'LIVE_STRATEGY_SCANNER';
/** Client order ids given to buys that auto-trade placed itself, including the ZTH and ComeBack ones. */
const AUTO_ORDER_ID = /^(zth-|cb-(orb|range)-)?auto-/;

export interface ExitEvaluation {
  checked: number;
  updatedStops: Array<{ symbol: string; oldSl: number; newSl: number; stage: string }>;
  closed: Array<{ symbol: string; reason: string; exitPrice: number; pnl?: number }>;
  errors: Array<{ symbol: string; reason: string }>;
}

export interface AutoTradeCycleResult {
  scanned: number;
  exits: { checked: number; updatedStops: number; closed: number };
  entered: Array<{ symbol: string; quantity: number; fillPrice: number; stopLoss: number; targetPrice: number; score: number }>;
  skipped: Array<{ symbol: string; reason: string }>;
}

const exitPnl = (average: number, order: { fillPrice?: number; quantity: number; charges: number }, ltp: number) =>
  round2(((order.fillPrice ?? ltp) - average) * order.quantity - order.charges);

function setupReason(
  setup: { strategyType: string; score: number; timeframe: string; rationale: string[] },
  extra: string[],
): PaperEntryReason {
  return {
    strategy: setup.strategyType,
    score: setup.score,
    timeframe: setup.timeframe,
    points: [...(setup.rationale ?? []), ...extra],
  };
}

function labReason(strategyId: string, ltp: number): PaperEntryReason {
  const strategy = LAB_STRATEGIES.find((s) => s.id === strategyId);
  return {
    strategy: strategy?.name ?? strategyId,
    timeframe: strategy?.interval,
    points: [...(strategy ? [strategy.rules] : []), `Bought at about ₹${ltp}`],
  };
}

interface OrderCosts {
  brokeragePerOrder?: number;
  intradayBrokerage?: number;
  /** Brokerage as a percent of order value, capped at the rupee amount; unset charges the rupee amount. */
  deliveryBrokeragePct?: number;
  /** The same for intraday shares and futures. Options always pay the rupee amount. */
  intradayBrokeragePct?: number;
  slippagePct?: number;
  /** ITEMISED charges each tax and fee; otherwise one built-in rate per instrument. */
  chargesModel?: 'FLAT' | 'ITEMISED';
  /** Slippage for options; unset uses slippagePct. */
  optionSlippagePct?: number;
  /** Share of a future's value that is blocked; unset uses the built-in rate. */
  marginRate?: number;
  dpCharge?: number;
  product?: 'NRML' | 'MIS';
}

const TIP_SOURCE = 'Pasted tip';
export type TrailRule = 'TARGETS' | 'COST' | 'NONE';

/** Orders placed by hand from a page of their own carry its name in the clientOrderId. */
function deskOf(clientOrderId?: string): string | undefined {
  if (clientOrderId?.startsWith('tip-')) return TIP_SOURCE;
  if (clientOrderId?.startsWith('zth-')) return 'AI - ZTH';
  if (clientOrderId?.startsWith('wealth-')) return 'AI - Wealth';
  if (clientOrderId?.startsWith('cb-orb-')) return 'ComeBack ORB';
  if (clientOrderId?.startsWith('cb-range-')) return 'ComeBack Range';
  return clientOrderId?.startsWith('cb-') ? 'ComeBack' : undefined;
}

function sourceOf(doc: PaperOrderDocument, strategy?: string): string {
  const desk = deskOf(doc.clientOrderId);
  if (desk) return desk;
  return LAB_STRATEGIES.find((s) => s.id === doc.labStrategy)?.name ?? strategy ?? (doc.clientOrderId?.startsWith('auto-') ? 'Auto-trade' : 'Manual');
}

const INDEX_DESK_DEFAULTS: IndexDeskSettings = {
  mode: 'MANUAL', amountPerTrade: 25_000, capitalCap: 0, maxTradesPerDay: 2, stopPct: 35, trapStopPct: 0, targetPct: 60, t1SellPct: 0, t2SellPct: 0, indices: ['NIFTY', 'BANKNIFTY'], lossStop: 0,
  modules: ['SQUEEZE'], expiryDayMaxLots: 0, expiryDayTrades: true, capitalFloor: 0,
};
const indexDeskOf = (account: { indexDesk?: unknown }): IndexDeskSettings => ({ ...INDEX_DESK_DEFAULTS, ...((account.indexDesk ?? {}) as Partial<IndexDeskSettings>) });

/** The part sales an index desk buy starts with: in whole lots, a third and two thirds of the way to the target. */
function bookingSteps(
  account: { indexDesk?: unknown },
  buy: { side: string; clientOrderId: string; quantity: number; targetPrice?: number; bookAt?: Array<{ price: number; pct: number }>; trailRule?: TrailRule },
  symbol: string,
  price: number,
): Array<{ price: number; quantity: number; stop: number; done: boolean }> | undefined {
  const contract = parseContract(symbol);
  if (buy.side === SetupDirection.BUY && buy.clientOrderId.startsWith('tip-')) return tipSteps(buy, contract ? INDEX_CONTRACTS[contract.underlying]?.lotSize : 1, price);
  if (buy.side !== SetupDirection.BUY || !buy.clientOrderId.startsWith('zth-') || !contract || !buy.targetPrice || buy.targetPrice <= price) return undefined;
  const desk = indexDeskOf(account);
  const lot = INDEX_CONTRACTS[contract.underlying].lotSize;
  const way = buy.targetPrice - price;
  const t1 = round2(price + way / 3);
  const steps = [
    { price: t1, pct: desk.t1SellPct, stop: price },
    { price: round2(price + (way * 2) / 3), pct: desk.t2SellPct, stop: t1 },
  ].flatMap((step) => {
    const quantity = Math.floor(((buy.quantity / lot) * step.pct) / 100) * lot;
    return quantity > 0 ? [{ price: step.price, quantity, stop: step.stop, done: false }] : [];
  });
  return steps.length ? steps : undefined;
}

/**
 * What happens to a tip buy at the targets before its last one: a part sale, a stop move, or both.
 * TARGETS lifts the stop to the cost at the first and then to the target before, COST lifts it to the
 * cost and leaves it there, NONE keeps the tip's stop. Contracts whose lot size is not known here are
 * not sold in parts.
 */
function tipSteps(
  buy: { quantity: number; targetPrice?: number; bookAt?: Array<{ price: number; pct: number }>; trailRule?: TrailRule },
  lot: number | undefined,
  price: number,
): Array<{ price: number; quantity: number; stop: number; done: boolean }> | undefined {
  const last = buy.targetPrice;
  if (!last || !buy.bookAt?.length) return undefined;
  const early = buy.bookAt.filter((s) => s.price > price && s.price < last).sort((a, b) => a.price - b.price);
  let left = buy.quantity;
  const steps = early.flatMap((step, i) => {
    const quantity = lot ? Math.min(left, Math.floor(((buy.quantity / lot) * step.pct) / 100) * lot) : 0;
    const stop = buy.trailRule === 'NONE' ? 0 : buy.trailRule === 'COST' || i === 0 ? price : early[i - 1].price;
    if (quantity <= 0 && !stop) return [];
    left -= quantity;
    return [{ price: step.price, quantity, stop, done: false }];
  });
  return steps.length ? steps : undefined;
}

const COMEBACK_DESK_DEFAULTS: ComeBackDeskSettings = {
  mode: 'MANUAL', budget: 50_000, capitalCap: 0, maxSignalsPerDay: 2, dailyLossLimit: 0, moveToCost: false, indices: ['NIFTY', 'BANKNIFTY'],
  strategies: ['orb', 'range'], confirmation: 'TIERED', stopPct: 15, targetR: 2, expiryDayTrades: true,
  entryCutoff: '15:15', squareOff: '15:15', reentryMinutes: 0, flipMinutes: 0, maxOpenLegs: 0,
};
const comeBackDeskOf = (account: { comeBackDesk?: unknown }): ComeBackDeskSettings => ({ ...COMEBACK_DESK_DEFAULTS, ...((account.comeBackDesk ?? {}) as Partial<ComeBackDeskSettings>) });
/** One signal of the breakout desk: its strategy, index and side, however many legs were bought. */
const comeBackSignalOf = (clientOrderId?: string): string | undefined =>
  /^cb-(orb|range|manual)(?:-auto)?-([A-Z]+)-\d{8}-\d+-(CE|PE)-/.exec(clientOrderId ?? '')?.slice(1).join('|');
/** A 5-minute bar is acted on only this long after it closed. */
const COMEBACK_FRESH_MS = 10 * 60_000;

const SENT_FOR_APPROVAL = 'Sent for your approval';

@Injectable()
export class PaperTradingService {
  private readonly logger = new Logger(PaperTradingService.name);
  constructor(
    @InjectModel(PaperAccount.name) private readonly accountModel: Model<PaperAccountDocument>,
    @InjectModel(PaperOrder.name) private readonly orderModel: Model<PaperOrderDocument>,
    @InjectModel(PaperLedgerEntry.name) private readonly ledgerModel: Model<PaperLedgerEntryDocument>,
    @Inject(MARKET_DATA_PROVIDER) private readonly marketData: MarketDataProvider,
    private readonly risk: RiskService,
    @Optional() private readonly realtime?: RealtimeService,
    @Optional() private readonly setupsService?: SetupsService,
    @Optional() @InjectModel(Setup.name) private readonly setupModel?: Model<SetupDocument>,
    @Optional() private readonly messaging?: MessagingService,
    @Optional() private readonly lab?: StrategyLabService,
    @Optional() private readonly journal?: JournalService,
    @Optional() private readonly nseOptionChain?: NseOptionChainProvider,
    @Optional() @InjectModel(UserPreference.name) private readonly prefModel?: Model<UserPreferenceDocument>,
    @Optional() @InjectModel(Notification.name) private readonly notifications?: Model<NotificationDocument>,
    @Optional() @InjectModel(PaperProposal.name) private readonly proposals?: Model<PaperProposalDocument>,
    @Optional() @InjectModel(PaperWaiting.name) private readonly waits?: Model<PaperWaitingDocument>,
    @Optional() private readonly deskRefusals?: DeskRefusalsService,
  ) {}

  private readonly maxQuoteAgeSeconds = Number(process.env.PAPER_MAX_QUOTE_AGE_SECONDS ?? 60);
  /** Free exchange feeds lag by a few minutes; anything older than this is not a tradable price. */
  private readonly maxDelayedQuoteAgeSeconds = Number(process.env.PAPER_MAX_DELAYED_QUOTE_AGE_SECONDS ?? 20 * 60);
  /** One exit check or auto cycle per account at a time; a second caller gets the running result. */
  private readonly runningExits = new Map<string, Promise<ExitEvaluation>>();
  private readonly runningCycles = new Map<string, Promise<AutoTradeCycleResult>>();
  private lastScan?: { at: number; result: Promise<number> };
  /** NIFTY trend verdict for one IST day; it only depends on completed daily bars. */
  private trendGate?: { day: number; verdict: ReturnType<typeof marketTrendGate>; short: ReturnType<typeof marketTrendGate> };

  getMarketStatus(): NseMarketSessionStatus {
    return getNseMarketSession();
  }

  private assertMarketOpen(): void {
    const inJest = process.env.JEST_WORKER_ID !== undefined && process.env.ENFORCE_MARKET_HOURS_IN_TEST !== 'true';
    if (inJest) return;
    const session = getNseMarketSession();
    if (!session.open) {
      throw new ServiceUnavailableException({
        code: 'MARKET_CLOSED',
        message: session.reason,
      });
    }
  }

  private isStale(quote: { asOf: Date; source: string }): boolean {
    const delayed = quote.source === 'YAHOO_DEV' || quote.source === 'NSE_CHARTING' || quote.source === 'NSE_AND_YAHOO';
    const maxAge = delayed ? Math.max(this.maxQuoteAgeSeconds, this.maxDelayedQuoteAgeSeconds) : this.maxQuoteAgeSeconds;
    return classifyQuoteAge(quote.asOf, new Date(), maxAge) === DataFreshness.STALE;
  }

  /**
   * A stock or index quote from the provider, or the model price of an index option/future. A derived price
   * keeps the index quote's time and source, so the same freshness rule applies to it.
   */
  private async quote(symbol: string): Promise<{ price: number; asOf: Date; source: string; changePercent?: number } | null> {
    const clean = symbol.toUpperCase().trim();
    const contract = parseContract(clean);
    if (contract) {
      if (contract.kind === 'OPTION' && this.nseOptionChain) {
        const liveOpt = await this.nseOptionChain
          .getLiveOptionQuote(contract.underlying, contract.strike, contract.optionType === 'PE' ? OptionType.PE : OptionType.CE, contract.expiry)
          .catch(() => null);
        // The chain answers with its nearest strike or expiry when it lacks the one asked for; that is another contract.
        if (liveOpt && liveOpt.ltp > 0 && liveOpt.strike === contract.strike && liveOpt.expiry === contract.expiry) {
          return { price: liveOpt.ltp, asOf: new Date(liveOpt.timestamp), source: liveOpt.source, changePercent: liveOpt.changePercent };
        }
      }
      const [spot, vix] = await Promise.all([
        this.marketData.getQuote(contract.underlying),
        this.marketData.getQuote('INDIAVIX').catch(() => null),
      ]);
      if (!spot || spot.price <= 0) return null;
      const price = modelPrice(contract, spot.price, vix && vix.price > 0 ? vix.price : DEFAULT_VIX, new Date());
      return { price, asOf: spot.asOf, source: spot.source };
    }

    // Stock option contract format: SYMBOL-YYYYMMDD-STRIKE-CE|PE (e.g. IOC-20270125-150-CE)
    const stockOpt = /^([A-Z0-9&-]+)-(\d{4})(\d{2})(\d{2})-(\d+(?:\.\d+)?)-(CE|PE)$/.exec(clean);
    if (stockOpt) {
      const [, underlying, yyyy, mm, dd, strikeStr, optKind] = stockOpt;
      const expiryIso = `${yyyy}-${mm}-${dd}`;
      const strike = Number(strikeStr);
      const optionType = optKind === 'PE' ? OptionType.PE : OptionType.CE;
      if (this.nseOptionChain) {
        const liveOpt = await this.nseOptionChain.getLiveOptionQuote(underlying, strike, optionType, expiryIso).catch(() => null);
        if (liveOpt && liveOpt.ltp > 0 && liveOpt.strike === strike && liveOpt.expiry === expiryIso) {
          return { price: liveOpt.ltp, asOf: new Date(liveOpt.timestamp), source: liveOpt.source, changePercent: liveOpt.changePercent };
        }
      }
      const spot = await this.marketData.getQuote(underlying);
      if (!spot || spot.price <= 0) return null;
      const intrinsic = Math.max(0, optionType === OptionType.CE ? spot.price - strike : strike - spot.price);
      return { price: round2(Math.max(0.5, intrinsic + spot.price * 0.015)), asOf: spot.asOf, source: spot.source };
    }

    return this.marketData.getQuote(clean);
  }

  /** MARKET orders need a fresh quote from the server. */
  private async assertFreshQuote(symbol: string, allowOld = false): Promise<{ price: number; source: string }> {
    const quote = await this.quote(symbol.toUpperCase().trim());
    if (!quote || (!allowOld && this.isStale(quote))) {
      throw new ServiceUnavailableException({
        code: 'STALE_FEED',
        message: 'Paper order rejected because market feed is stale',
      });
    }
    return { price: quote.price, source: quote.source };
  }

  private toAccountDto(doc: PaperAccountDocument): PaperAccountDto {
    return {
      id: doc._id.toString(),
      name: doc.name,
      initialBalance: doc.initialBalance,
      cashBalance: doc.cashBalance,
      totalChargesPaid: doc.totalChargesPaid,
      realizedPnl: doc.realizedPnl,
      autoInstruments: [...(doc.autoInstruments ?? ['STOCKS'])],
      autoSizing: doc.autoSizing ?? 'BALANCE',
      autoTrade: Boolean(doc.autoTrade),
      approvalRequired: Boolean(doc.approvalRequired),
      priceWait: doc.priceWait ?? 'OFF',
      priceWaitBand: doc.priceWaitBand ?? 0.5,
      indexDesk: indexDeskOf(doc),
      comeBackDesk: comeBackDeskOf(doc),
      label: 'SIMULATED',
      createdAt: (doc as unknown as { createdAt: Date }).createdAt?.toISOString() ?? new Date().toISOString(),
    };
  }

  private toOrderDto(doc: PaperOrderDocument): PaperOrderDto {
    return {
      id: doc._id.toString(),
      accountId: doc.accountId.toString(),
      symbol: doc.symbol,
      side: doc.side,
      orderType: doc.orderType,
      triggerPrice: doc.triggerPrice,
      quantity: doc.quantity,
      requestedPrice: doc.requestedPrice,
      fillPrice: doc.fillPrice,
      slippage: doc.slippage,
      product: doc.product,
      requestedQuantity: doc.requestedQuantity,
      cancelReason: doc.cancelReason,
      charges: doc.charges,
      stopLoss: doc.stopLoss,
      targetPrice: doc.targetPrice,
      trailTarget: doc.trailTarget,
      trailingSl: doc.trailingSl,
      exitReason: doc.exitReason,
      why: doc.entryReason,
      filledAt: doc.filledAt?.toISOString(),
      status: doc.status,
      label: 'SIMULATED',
      createdAt: (doc as unknown as { createdAt: Date }).createdAt?.toISOString() ?? new Date().toISOString(),
    };
  }

  private async getOwnedAccount(userId: string, id: string): Promise<PaperAccountDocument> {
    if (!Types.ObjectId.isValid(id)) {
      throw new NotFoundException({ code: 'PAPER_ACCOUNT_NOT_FOUND', message: 'Paper account not found' });
    }
    const doc = await this.accountModel.findById(id);
    if (!doc || doc.deletedAt) {
      throw new NotFoundException({ code: 'PAPER_ACCOUNT_NOT_FOUND', message: 'Paper account not found' });
    }
    if (doc.userId.toString() !== userId) {
      throw new ForbiddenException({ code: 'FORBIDDEN_PAPER_ACCOUNT', message: 'Access denied' });
    }
    return doc;
  }

  private resolveIdempotentOrder(
    existing: PaperOrderDocument,
    payload: {
      accountId: string;
      symbol: string;
      side: SetupDirection;
      orderType: 'MARKET' | 'LIMIT';
      quantity: number;
      requestedPrice: number;
      triggerPrice?: number;
    },
  ): PaperOrderDto {
    const matches =
      existing.accountId.toString() === payload.accountId &&
      existing.symbol === payload.symbol.toUpperCase().trim() &&
      existing.side === payload.side &&
      existing.orderType === payload.orderType &&
      (existing.requestedQuantity ?? existing.quantity) === payload.quantity &&
      existing.triggerPrice === payload.triggerPrice &&
      // A stop order's own price is its trigger, whatever price the caller saw.
      (Boolean(payload.triggerPrice && payload.orderType === 'MARKET') || existing.requestedPrice === payload.requestedPrice);
    if (!matches) {
      throw new ConflictException({
        code: 'PAPER_ORDER_IDEMPOTENCY_CONFLICT',
        message: 'clientOrderId was already used with a different order request',
      });
    }
    return this.toOrderDto(existing);
  }

  private isDuplicateKeyError(error: unknown): error is { code: number } {
    return typeof error === 'object' && error !== null && 'code' in error && error.code === 11000;
  }

  async createAccount(userId: string, name: string, requestedBalance?: number): Promise<PaperAccountDto> {
    const initialBalance =
      requestedBalance ?? (await this.prefModel?.findOne({ userId: new Types.ObjectId(userId) }))?.startingCash ?? 100000;
    const doc = await this.accountModel.create({
      userId: new Types.ObjectId(userId),
      name: name.trim(),
      initialBalance: round2(initialBalance),
      cashBalance: round2(initialBalance),
      totalChargesPaid: 0,
      realizedPnl: 0,
    });
    return this.toAccountDto(doc);
  }

  async renameAccount(userId: string, accountId: string, name: string): Promise<PaperAccountDto> {
    const account = await this.getOwnedAccount(userId, accountId);
    const trimmed = name.trim();
    if (!trimmed) throw new BadRequestException({ code: 'INVALID_NAME', message: 'Give the portfolio a name' });
    await this.accountModel.updateOne({ _id: account._id }, { $set: { name: trimmed } });
    return this.toAccountDto(await this.getOwnedAccount(userId, accountId));
  }

  /** Hides an empty portfolio. Orders and ledger stay for the record. */
  async deleteAccount(userId: string, accountId: string): Promise<void> {
    const account = await this.getOwnedAccount(userId, accountId);
    const refuse = (message: string) => new ConflictException({ code: 'PAPER_ACCOUNT_IN_USE', message });
    if ((await this.listPositions(userId, accountId)).some((p) => p.quantity > 0)) {
      throw refuse('Sell the open positions before deleting this portfolio');
    }
    if (await this.orderModel.exists({ accountId: account._id, status: 'PENDING' })) {
      throw refuse('Cancel the waiting orders before deleting this portfolio');
    }
    if ((await this.listAccounts(userId)).length <= 1) throw refuse('This is your only portfolio; create another first');
    await this.accountModel.updateOne({ _id: account._id }, { $set: { deletedAt: new Date() } });
  }

  /** More virtual cash. It raises the starting balance too, so it never shows up as profit. */
  async addFunds(userId: string, accountId: string, amount: number): Promise<PaperAccountDto> {
    const account = await this.getOwnedAccount(userId, accountId);
    const value = round2(amount);
    await this.accountModel.updateOne({ _id: account._id }, { $inc: { cashBalance: value, initialBalance: value } });
    return this.toAccountDto(await this.getOwnedAccount(userId, accountId));
  }

  async listAccounts(userId: string): Promise<PaperAccountDto[]> {
    const docs = await this.accountModel
      .find({ userId: new Types.ObjectId(userId), deletedAt: null })
      .sort({ createdAt: -1 });
    return docs.map((doc) => this.toAccountDto(doc));
  }

  async getAccount(userId: string, id: string): Promise<PaperAccountDto> {
    return this.toAccountDto(await this.getOwnedAccount(userId, id));
  }

  async setAutoInstruments(
    userId: string,
    accountId: string,
    instruments: PaperInstrument[],
    sizing?: 'BALANCE' | 'RISK',
  ): Promise<PaperAccountDto> {
    const account = await this.getOwnedAccount(userId, accountId);
    await this.accountModel.updateOne(
      { _id: account._id },
      { $set: { autoInstruments: [...new Set(instruments)], ...(sizing ? { autoSizing: sizing } : {}) } },
    );
    return this.toAccountDto(await this.getOwnedAccount(userId, accountId));
  }

  /** `enabled`: the server runs auto-trade with no browser open. `approval`: auto buys wait for the owner. */
  async setAutoTrade(
    userId: string,
    accountId: string,
    settings: { enabled?: boolean; approval?: boolean; priceWait?: PriceWaitMode; priceWaitBand?: number },
  ): Promise<PaperAccountDto> {
    const account = await this.getOwnedAccount(userId, accountId);
    const $set = {
      ...(settings.enabled === undefined ? {} : { autoTrade: settings.enabled }),
      ...(settings.approval === undefined ? {} : { approvalRequired: settings.approval }),
      ...(settings.priceWait === undefined ? {} : { priceWait: settings.priceWait }),
      ...(settings.priceWaitBand === undefined ? {} : { priceWaitBand: settings.priceWaitBand }),
    };
    await this.accountModel.updateOne({ _id: account._id }, { $set });
    return this.toAccountDto(await this.getOwnedAccount(userId, accountId));
  }

  async setIndexDesk(userId: string, accountId: string, settings: Partial<IndexDeskSettings>): Promise<PaperAccountDto> {
    const account = await this.getOwnedAccount(userId, accountId);
    const given = Object.fromEntries(Object.entries(settings).filter(([, value]) => value !== undefined));
    await this.accountModel.updateOne({ _id: account._id }, { $set: { indexDesk: { ...indexDeskOf(account), ...given } } });
    return this.toAccountDto(await this.getOwnedAccount(userId, accountId));
  }

  async setComeBackDesk(userId: string, accountId: string, settings: Partial<ComeBackDeskSettings>): Promise<PaperAccountDto> {
    const account = await this.getOwnedAccount(userId, accountId);
    const given = Object.fromEntries(Object.entries(settings).filter(([, value]) => value !== undefined));
    await this.accountModel.updateOne({ _id: account._id }, { $set: { comeBackDesk: { ...comeBackDeskOf(account), ...given } } });
    return this.toAccountDto(await this.getOwnedAccount(userId, accountId));
  }

  /** Buys, or asks about, the breakout desk's live signals for the portfolios that switched it on. */
  async sweepComeBackDesk(open = getNseMarketSession().open): Promise<void> {
    if (!open || !this.setupsService || pastDayEnd(new Date())) return;
    const accounts = (await this.accountModel.find({ deletedAt: null })).filter((a) => comeBackDeskOf(a).mode !== 'MANUAL');
    if (accounts.length === 0) return;
    const { indices } = await this.setupsService.scanComeBack();
    for (const account of accounts) {
      await this.enterComeBackDesk(account, indices).catch((err: Error) => this.logger.warn(`breakout desk failed for account ${account._id}: ${err.message}`));
    }
  }

  private async enterComeBackDesk(account: PaperAccountDocument, indices: Awaited<ReturnType<SetupsService['scanComeBack']>>['indices']): Promise<void> {
    const userId = account.userId.toString();
    const accountId = account._id.toString();
    const desk = comeBackDeskOf(account);
    const today = istDayStart(new Date());
    if (pastSquareOff(new Date(), desk.entryCutoff) || pastDayEnd(new Date(), desk.squareOff)) return;
    for (const index of indices) {
      const signal = comeBackSignal(index.signals, desk);
      // A model price, or a bar that closed a while ago, is good enough to look at but not to buy on.
      const age = index.barTime ? Date.now() - new Date(index.barTime).getTime() - 5 * 60_000 : Infinity;
      if (!signal || !index.live || age > COMEBACK_FRESH_MS || !desk.indices.includes(index.underlying)) continue;
      const symbolOf = (strike: number) => `${index.underlying}-${index.expiry.replace(/-/g, '')}-${strike}-${signal.side}`;
      const refuse = async (gate: string, reason: string, legs = index.legs[signal.side]) => {
        for (const leg of legs) {
          const { stopLoss, target } = comeBackLegLevels(leg.ltp, desk);
          const refusal: Refusal = { desk: 'COMEBACK', symbol: symbolOf(leg.strike), gate, reason, entry: leg.ltp, stop: stopLoss, target };
          await this.deskRefusals?.record(account, refusal);
        }
      };
      if (!desk.expiryDayTrades && index.expiry === istDateOf(new Date())) {
        await refuse('EXPIRY_OFF', 'Buying on the expiry day is off');
        continue;
      }

      const orders = await this.orderModel.find({ accountId: account._id, status: 'FILLED', side: SetupDirection.BUY });
      const asked = (await this.proposals?.find({ accountId: account._id, createdAt: { $gte: today } })) ?? [];
      const used = new Set(
        [...orders.filter((o) => o.createdAt >= today), ...asked].flatMap((o) => comeBackSignalOf(o.clientOrderId) ?? []),
      );
      if (used.has(`${signal.strategy}|${index.underlying}|${signal.side}`)) continue;
      if (used.size >= desk.maxSignalsPerDay) {
        await refuse('DAILY_LIMIT', `${desk.maxSignalsPerDay} signals a day already taken`);
        continue;
      }
      if (desk.dailyLossLimit > 0) {
        const net = (await this.getPerformance(userId, accountId)).trades
          .filter((t) => t.strategy.startsWith('ComeBack') && new Date(t.closedAt) >= today)
          .reduce((total, t) => total + t.netPnl, 0);
        if (net <= -desk.dailyLossLimit) {
          await refuse('LOSS_STOP', `Today's loss of ₹${-net} reaches the desk's limit of ₹${desk.dailyLossLimit}`);
          continue;
        }
      }
      const deskSymbols = new Set(orders.filter((o) => isDeskOrder(o.clientOrderId)).map((o) => o.symbol));
      const held = (await this.listPositions(userId, accountId)).filter((p) => p.quantity > 0 && deskSymbols.has(p.symbol));
      if (held.some((p) => parseContract(p.symbol)?.underlying === index.underlying)) continue;
      const sold = (await this.orderModel.find({ accountId: account._id, status: 'FILLED', side: SetupDirection.SELL }))
        .filter((o) => deskSymbols.has(o.symbol) && parseContract(o.symbol)?.underlying === index.underlying)
        .map((o) => ({ side: (o.symbol.endsWith('-CE') ? 'CE' : 'PE') as 'CE' | 'PE', at: o.filledAt ?? o.createdAt }))
        .filter((exit) => exit.at >= today)
        .sort((a, b) => b.at.getTime() - a.at.getTime());
      // The latest exit of each side decides its own wait.
      const cooling = (['CE', 'PE'] as const).some((side) => comeBackCooling(sold.find((e) => e.side === side) ?? null, signal.side, new Date(), desk));
      if (cooling) {
        await refuse('COOLING', 'Still waiting after the last exit');
        continue;
      }
      let openLegs = held.length;

      let invested = held.reduce((total, p) => total + investedValue(p.symbol, p.quantity, p.averagePrice, p.marginRate), 0);
      const bought: string[] = [];
      for (const leg of index.legs[signal.side]) {
        const symbol = symbolOf(leg.strike);
        const quantity = Math.floor(desk.budget / 3 / (leg.ltp * index.lotSize)) * index.lotSize;
        if (quantity < 1) {
          await refuse('BUDGET', `A third of ₹${desk.budget} does not buy one lot`, [leg]);
          continue;
        }
        const cost = investedValue(symbol, quantity, leg.ltp);
        if (desk.capitalCap > 0 && invested + cost > desk.capitalCap) {
          await refuse('CAPITAL_CAP', `The desk's capital cap of ₹${desk.capitalCap} would be passed`, [leg]);
          continue;
        }
        if (desk.maxOpenLegs > 0 && openLegs >= desk.maxOpenLegs) {
          await refuse('OPEN_LEGS', `${desk.maxOpenLegs} legs already open`, [leg]);
          continue;
        }
        const levels = comeBackLegLevels(leg.ltp, desk);
        try {
          const order = await this.autoBuy(
            userId,
            {
              accountId,
              symbol,
              side: SetupDirection.BUY,
              orderType: 'MARKET',
              quantity,
              requestedPrice: leg.ltp,
              clientOrderId: `cb-${signal.strategy}-auto-${symbol}-${istDateOf(new Date())}`,
              stopLoss: levels.stopLoss,
              targetPrice: levels.target,
              trailingSl: true,
            },
            desk.mode === 'ASK',
          );
          invested += cost;
          openLegs++;
          bought.push(`${paperSymbolLabel(symbol)} qty ${order.quantity} at ₹${order.fillPrice ?? leg.ltp}`);
        } catch (err) {
          const why = (err as Error).message;
          if (why !== SENT_FOR_APPROVAL) await refuse('ORDER_REFUSED', why, [leg]);
          this.logger.log(`breakout desk did not buy ${symbol}: ${why}`);
        }
      }
      if (bought.length) this.alert(userId, 'Breakout desk entry', bought.join(', '), 'TRADES');
    }
  }

  /** After one leg is sold at its target, the other legs on that index and side stop at their cost. */
  private async moveDeskStopsToCost(userId: string, accountId: string, sold: string, result: ExitEvaluation): Promise<void> {
    const from = parseContract(sold);
    if (!from || !comeBackDeskOf(await this.getOwnedAccount(userId, accountId)).moveToCost) return;
    for (const pos of await this.listPositions(userId, accountId)) {
      const contract = parseContract(pos.symbol);
      if (pos.quantity <= 0 || pos.symbol === sold || contract?.underlying !== from.underlying || !pos.symbol.endsWith(sold.slice(-3))) continue;
      const protector = protectiveOrder(
        await this.orderModel.find({ accountId: new Types.ObjectId(accountId), symbol: pos.symbol, status: 'FILLED' }).sort({ createdAt: 1 }),
      );
      if (!protector || !isDeskOrder(protector.clientOrderId) || (protector.stopLoss ?? 0) >= pos.averagePrice) continue;
      const quote = await this.quote(pos.symbol);
      // Below the buy price a stop at cost would sell at once, so that leg keeps its stop.
      if (!quote || this.isStale(quote) || quote.price <= pos.averagePrice) continue;
      const stopLoss = round2(pos.averagePrice);
      await this.orderModel.updateOne({ _id: protector._id }, { $set: { stopLoss } });
      result.updatedStops.push({ symbol: pos.symbol, oldSl: protector.stopLoss ?? 0, newSl: stopLoss, stage: 'BREAKEVEN_LOCKED' });
    }
  }

  /** Buys, or asks about, the index desk's confirmed setups for the portfolios that switched it on. */
  async sweepIndexDesk(open = getNseMarketSession().open): Promise<void> {
    if (!open || !this.setupsService) return;
    // Scanned even with nobody buying automatically, so that the day's history is complete.
    const { indices } = await this.setupsService.scanZth();
    const accounts = (await this.accountModel.find({ deletedAt: null })).filter((a) => indexDeskOf(a).mode !== 'MANUAL');
    for (const account of accounts) {
      await this.enterIndexDesk(account, indices).catch((err: Error) => this.logger.warn(`index desk failed for account ${account._id}: ${err.message}`));
    }
  }

  private async enterIndexDesk(account: PaperAccountDocument, indices: Awaited<ReturnType<SetupsService['scanZth']>>['indices']): Promise<void> {
    const userId = account.userId.toString();
    const accountId = account._id.toString();
    const desk = indexDeskOf(account);
    for (const index of indices) {
      const squeeze = index.status === 'SQUEEZE_CONFIRMED' && desk.modules.includes('SQUEEZE') ? index.candidate : null;
      const c = squeeze ?? index.others?.find((o) => desk.modules.includes(o.module))?.candidate;
      // A model price is good enough to look at, not to buy on.
      if (!c || !index.live || !desk.indices.includes(index.underlying)) continue;

      const orders = await this.orderModel.find({ accountId: account._id, status: 'FILLED' }).sort({ createdAt: 1 });
      const mine = orders.filter((o) => o.side === SetupDirection.BUY && o.clientOrderId?.startsWith('zth-'));
      const dayStart = istDayStart(new Date()).getTime();
      const held = (await this.listPositions(userId, accountId)).filter((p) => p.quantity > 0 && mine.some((o) => o.symbol === p.symbol));
      if (held.some((p) => parseContract(p.symbol)?.underlying === index.underlying)) continue;

      const symbol = `${index.underlying}-${c.expiry.replace(/-/g, '')}-${c.strike}-${c.optionType}`;
      const clientOrderId = `zth-auto-${symbol}-${istDateOf(new Date())}`;
      if (orders.some((o) => o.clientOrderId === clientOrderId)) continue;
      const module = squeeze ? 'SQUEEZE' : index.others!.find((o) => o.candidate === c)!.module;
      const levels = indexDeskLevels(c.ltp, module, desk);
      const refuse = (gate: string, reason: string) =>
        this.deskRefusals?.record(account, { desk: 'ZTH', symbol, gate, reason, entry: c.ltp, stop: levels.stopLoss, target: levels.targetPrice });
      if (mine.filter((o) => o.createdAt.getTime() >= dayStart).length >= desk.maxTradesPerDay) {
        await refuse('DAILY_LIMIT', `${desk.maxTradesPerDay} trades a day already taken`);
        continue;
      }
      if (desk.lossStop > 0) {
        const own = (await this.getPerformance(userId, accountId)).byStrategy.find((g) => g.key === 'AI - ZTH');
        if (own && own.netPnl <= -desk.lossStop) {
          await refuse('LOSS_STOP', `The desk has lost ₹${-own.netPnl}, which reaches its stop of ₹${desk.lossStop}`);
          continue;
        }
      }
      const expiresToday = c.expiry === istDateOf(new Date());
      if (expiresToday && !desk.expiryDayTrades) {
        await refuse('EXPIRY_OFF', 'Buying on the expiry day is off');
        continue;
      }
      let lots = Math.floor(desk.amountPerTrade / (c.ltp * c.lotSize));
      if (desk.expiryDayMaxLots > 0 && expiresToday) lots = Math.min(lots, desk.expiryDayMaxLots);
      const quantity = lots * c.lotSize;
      if (quantity < 1) {
        await refuse('BUDGET', `₹${desk.amountPerTrade} does not buy one lot`);
        continue;
      }
      if (desk.capitalFloor > 0 && (await this.getOwnedAccount(userId, accountId)).cashBalance - investedValue(symbol, quantity, c.ltp) < desk.capitalFloor) {
        await refuse('CASH_FLOOR', `Cash would fall below ₹${desk.capitalFloor}`);
        continue;
      }
      const invested = held.reduce((total, p) => total + investedValue(p.symbol, p.quantity, p.averagePrice, p.marginRate), 0);
      if (desk.capitalCap > 0 && invested + investedValue(symbol, quantity, c.ltp) > desk.capitalCap) {
        await refuse('CAPITAL_CAP', `The desk's capital cap of ₹${desk.capitalCap} would be passed`);
        continue;
      }

      try {
        const order = await this.autoBuy(
          userId,
          {
            accountId,
            symbol,
            side: SetupDirection.BUY,
            orderType: 'MARKET',
            quantity,
            requestedPrice: c.ltp,
            clientOrderId,
            ...levels,
            trailingSl: true,
          },
          desk.mode === 'ASK',
        );
        this.alert(userId, 'Index desk entry', `${paperSymbolLabel(symbol)} qty ${order.quantity} at ₹${order.fillPrice ?? c.ltp}`, 'TRADES');
      } catch (err) {
        const why = (err as Error).message;
        if (why !== SENT_FOR_APPROVAL) await refuse('ORDER_REFUSED', why);
        this.logger.log(`index desk did not buy ${symbol}: ${why}`);
      }
    }
  }

  /** Sends an auto-trade buy, or parks it for approval when `ask` or the portfolio asks for that. */
  private async autoBuy(userId: string, request: Parameters<PaperTradingService['submitOrder']>[1], ask?: boolean): Promise<PaperOrderDto> {
    const account = await this.getOwnedAccount(userId, request.accountId);
    const { autoPaused, autoCapital, maxAutoTradesPerDay } = await this.risk.getSettings(userId);
    if (autoPaused) throw new Error('Auto-trade is stopped in your limits');
    await this.assertWithinDailyAutoTrades(request.accountId, maxAutoTradesPerDay);
    await this.assertWithinAutoCapital(userId, request, autoCapital);
    if (!(ask ?? account.approvalRequired) || !this.proposals) return this.submitOrder(userId, request);

    const added = await this.proposals
      .create({ userId: account.userId, accountId: account._id, clientOrderId: request.clientOrderId, request })
      .then(() => true)
      .catch((err) => {
        if (this.isDuplicateKeyError(err)) return false;
        throw err;
      });
    if (added) {
      this.alert(userId, 'Auto-trade needs your approval', `${paperSymbolLabel(request.symbol)} qty ${request.quantity} at about ₹${request.requestedPrice}. Approve it on AI Radar today.`, 'TRADES');
    }
    throw new Error(SENT_FOR_APPROVAL);
  }

  /** Refuses an auto buy once today's filled auto buys in this portfolio have reached the limit. */
  private async assertWithinDailyAutoTrades(accountId: string, limit?: number): Promise<void> {
    if (!limit) return;
    if ((await this.autoTradesToday(accountId)) >= limit) {
      throw new ConflictException({ code: 'PAPER_AUTO_TRADE_LIMIT', message: `Auto-trade has had its ${limit} auto trades for today` });
    }
  }

  private autoTradesToday(accountId: string) {
    return this.orderModel.countDocuments({
      accountId: new Types.ObjectId(accountId),
      status: 'FILLED',
      side: SetupDirection.BUY,
      clientOrderId: AUTO_ORDER_ID,
      createdAt: { $gte: istDayStart(new Date()) },
    });
  }

  async getLimitUse(userId: string, accountId: string): Promise<PaperLimitUseDto> {
    await this.getOwnedAccount(userId, accountId);
    const [autoTrades, fills, positions] = await Promise.all([
      this.autoTradesToday(accountId),
      this.orderModel.find({ accountId: new Types.ObjectId(accountId), status: 'FILLED' }).sort({ createdAt: 1 }),
      this.listPositions(userId, accountId),
    ]);
    return {
      autoTrades,
      openPositions: positions.filter((p) => p.quantity > 0).length,
      realisedLoss: realisedLossToday(fills, new Date()),
    };
  }

  /** Refuses a buy that would take auto-trade's holdings in this portfolio past the cap. */
  private async assertWithinAutoCapital(userId: string, request: Parameters<PaperTradingService['submitOrder']>[1], cap?: number): Promise<void> {
    if (!cap) return;
    const orders = await this.orderModel
      .find({ accountId: new Types.ObjectId(request.accountId), status: 'FILLED', side: SetupDirection.BUY })
      .sort({ createdAt: 1 });
    // A holding belongs to auto-trade when its latest buy did.
    const latest = new Map(orders.map((o) => [o.symbol, o.clientOrderId]));
    const used = (await this.listPositions(userId, request.accountId))
      .filter((p) => p.quantity > 0 && AUTO_ORDER_ID.test(latest.get(p.symbol) ?? ''))
      .reduce((total, p) => total + investedValue(p.symbol, p.quantity, p.averagePrice, p.marginRate), 0);
    if (used + investedValue(request.symbol, request.quantity, request.requestedPrice, (await this.userCosts(userId)).marginRate) > cap) {
      throw new ConflictException({ code: 'PAPER_AUTO_CAPITAL_CAP', message: `Over the auto-trade capital cap of ₹${cap}` });
    }
  }

  /** Today's buys still waiting, oldest first. A signal from an earlier day is too old to act on. */
  async listProposals(userId: string, accountId: string): Promise<PaperProposalDto[]> {
    await this.getOwnedAccount(userId, accountId);
    const docs =
      (await this.proposals
        ?.find({ accountId: new Types.ObjectId(accountId), status: 'PENDING', createdAt: { $gte: istDayStart(new Date()) } })
        .sort({ createdAt: 1 })) ?? [];
    return docs.map((doc) => {
      const request = doc.request as Parameters<PaperTradingService['submitOrder']>[1];
      return {
        id: doc._id.toString(),
        symbol: request.symbol,
        quantity: request.quantity,
        price: request.requestedPrice,
        stopLoss: request.stopLoss,
        targetPrice: request.targetPrice,
        createdAt: doc.createdAt?.toISOString() ?? '',
      };
    });
  }

  async decideProposal(userId: string, proposalId: string, approve: boolean): Promise<void> {
    const doc = Types.ObjectId.isValid(proposalId) ? await this.proposals?.findById(proposalId) : null;
    if (!doc || doc.userId.toString() !== userId || doc.status !== 'PENDING' || (doc.createdAt ?? new Date(0)) < istDayStart(new Date())) {
      throw new NotFoundException({ code: 'PAPER_PROPOSAL_NOT_FOUND', message: 'This approval was not found or is too old' });
    }
    if (approve) {
      const request = doc.request as Parameters<PaperTradingService['submitOrder']>[1];
      // The price has moved since the signal: never buy past its own stop or target.
      const { price } = await this.assertFreshQuote(request.symbol);
      if ((request.stopLoss && price <= request.stopLoss) || (request.targetPrice && price >= request.targetPrice)) {
        throw new ConflictException({ code: 'PAPER_PROPOSAL_MISSED', message: `The price is now ₹${round2(price)}, outside this trade's stop-loss and target. Reject it.` });
      }
      const limits = await this.risk.getSettings(userId);
      await this.assertWithinDailyAutoTrades(request.accountId, limits.maxAutoTradesPerDay);
      await this.assertWithinAutoCapital(userId, { ...request, requestedPrice: price }, limits.autoCapital);
      await this.submitOrder(userId, { ...request, requestedPrice: price });
    }
    doc.status = approve ? 'APPROVED' : 'REJECTED';
    await doc.save();
  }

  /** Today's setups still waiting for their price, oldest first. */
  async listWaiting(userId: string, accountId: string): Promise<PaperWaitingDto[]> {
    const account = await this.getOwnedAccount(userId, accountId);
    if ((account.priceWait ?? 'OFF') === 'OFF') return [];
    const docs =
      (await this.waits
        ?.find({ accountId: new Types.ObjectId(accountId), status: 'WAITING', createdAt: { $gte: istDayStart(new Date()) } })
        .sort({ createdAt: 1 })) ?? [];
    return docs.map((doc) => {
      const setup = doc.setup as unknown as SetupItem;
      const band = account.priceWait === 'RANGE' ? (account.priceWaitBand ?? 0.5) / 100 : 0;
      return {
        id: doc._id.toString(),
        symbol: doc.symbol,
        entry: doc.entry,
        low: round2(doc.entry * (1 - band)),
        high: round2(doc.entry * (1 + band)),
        stopLoss: setup.stopLoss,
        target: setup.targets[0],
        createdAt: doc.createdAt?.toISOString() ?? '',
      };
    });
  }

  async cancelWaiting(userId: string, waitingId: string): Promise<void> {
    const found = Types.ObjectId.isValid(waitingId)
      ? await this.waits?.findOneAndUpdate(
          { _id: new Types.ObjectId(waitingId), userId: new Types.ObjectId(userId), status: 'WAITING' },
          { $set: { status: 'CANCELLED' } },
        )
      : null;
    if (!found) throw new NotFoundException({ code: 'PAPER_WAITING_NOT_FOUND', message: 'This waiting setup was not found' });
  }

  /** Buys the waiting setups whose price has arrived. A wait is good for the IST day it began. */
  async fillWaitingEntries(): Promise<void> {
    if (!this.waits) return;
    try {
      this.assertMarketOpen();
    } catch {
      return;
    }
    const waiting = await this.waits.find({ status: 'WAITING', createdAt: { $gte: istDayStart(new Date()) } }).sort({ createdAt: 1 });
    for (const entry of waiting) {
      try {
        await this.tryWaitingEntry(entry);
      } catch (err) {
        this.logger.warn(`waiting entry ${entry.symbol} not bought: ${(err as Error).message}`);
      }
    }
  }

  private async tryWaitingEntry(wait: PaperWaitingDocument): Promise<void> {
    const userId = wait.userId.toString();
    const accountId = wait.accountId.toString();
    const account = await this.getOwnedAccount(userId, accountId);
    const mode = account.priceWait ?? 'OFF';
    if (mode === 'OFF') return;
    const quote = await this.marketData.getQuote(wait.symbol).catch(() => null);
    if (!quote || quote.price <= 0 || this.isStale(quote)) return;
    const ltp = round2(quote.price);
    const setup = wait.setup as unknown as SetupItem;
    const close = async (status: 'DONE' | 'MISSED') =>
      this.waits!.findOneAndUpdate({ _id: wait._id, status: 'WAITING' }, { $set: { status } });
    if (ltp <= setup.stopLoss) {
      await close('MISSED');
      return;
    }
    const reached =
      mode === 'RANGE'
        ? Math.abs(ltp - wait.entry) <= (wait.entry * (account.priceWaitBand ?? 0.5)) / 100
        : wait.fromAbove
          ? ltp <= wait.entry
          : ltp >= wait.entry;
    if (!reached) return;

    const { verdict, short } = await this.checkMarketTrend();
    if (!verdict.allowed || !short.allowed) return;
    const positions = await this.listPositions(userId, accountId);
    const open = positions.filter((p) => p.quantity > 0);
    if (open.some((p) => p.symbol.toUpperCase() === wait.symbol)) return;
    const soldToday = await this.orderModel.find({ accountId: wait.accountId, status: 'FILLED' }).sort({ createdAt: 1 });
    const dayStart = istDayStart(new Date()).getTime();
    if (soldToday.some((o) => o.symbol === wait.symbol && o.side === SetupDirection.SELL && o.createdAt.getTime() >= dayStart)) return;
    const settings = await this.risk.getSettings(userId);
    const plan = planEntry({
      ltp,
      setup: { ...setup, entryZone: { min: ltp, max: ltp } },
      equity: account.cashBalance + open.reduce((total, p) => total + investedValue(p.symbol, p.quantity, p.averagePrice, p.marginRate), 0),
      availableCash: account.cashBalance - (account.reservedCash ?? 0),
      riskPercent: settings.riskPerTradePercent || 1,
      sizing: account.autoSizing ?? 'BALANCE',
    });
    if (!plan.ok) return;

    // Taken before buying so that a second sweep cannot buy it again.
    if (!(await close('DONE'))) return;
    try {
      const order = await this.autoBuy(userId, {
        accountId,
        symbol: wait.symbol,
        side: SetupDirection.BUY,
        orderType: 'MARKET',
        quantity: plan.quantity,
        requestedPrice: ltp,
        clientOrderId: wait.clientOrderId,
        stopLoss: plan.stopLoss,
        targetPrice: plan.target,
        trailTarget: plan.trailTarget,
        trailingSl: true,
        entryReason: setupReason(setup, [
          `Waited for the price: ₹${ltp} reached the entry ₹${wait.entry}`,
          `The trend was clear (ADX ${wait.adx}, at least ${MIN_TREND_ADX}) and NIFTY was above its ${SHORT_TREND_SMA_DAYS}-day average`,
        ]),
      });
      this.alert(userId, 'Paper auto-trade entry', `${wait.symbol} qty ${plan.quantity} at ₹${order.fillPrice ?? ltp} after waiting for its price`, 'TRADES');
    } catch (err) {
      // Parked for approval is the end of the wait; any other refusal keeps watching.
      if (!account.approvalRequired || (err as Error).message !== SENT_FOR_APPROVAL) {
        await this.waits!.updateOne({ _id: wait._id }, { $set: { status: 'WAITING' } });
      }
      throw err;
    }
  }

  /** Expiries, lot size and at-the-money strike for the order ticket. */
  async listContracts(underlying: string) {
    const name = underlying.toUpperCase().trim() as Underlying;
    const spec = INDEX_CONTRACTS[name];
    if (!spec) throw new BadRequestException({ code: 'INVALID_UNDERLYING', message: `Only ${PAPER_INDICES.join(', ')}` });
    const spot = await this.marketData.getQuote(name);
    if (!spot) throw new ServiceUnavailableException({ code: 'STALE_FEED', message: 'Index level unavailable' });
    const now = new Date();
    return {
      underlying: name,
      spot: round2(spot.price),
      atmStrike: Math.round(spot.price / spec.strikeStep) * spec.strikeStep,
      strikeStep: spec.strikeStep,
      lotSize: spec.lotSize,
      optionExpiries: expiryDates(name, 'OPTION', now),
      futureExpiries: expiryDates(name, 'FUTURE', now),
    };
  }

  /** Price the paper engine would fill around: provider quote, or the model price of a contract. */
  async getPaperQuote(symbol: string) {
    const clean = symbol.toUpperCase().trim();
    const quote = await this.quote(clean);
    if (!quote) throw new ServiceUnavailableException({ code: 'STALE_FEED', message: 'No quote for this symbol' });
    const changePercent = 'changePercent' in quote ? quote.changePercent : undefined;
    return { symbol: clean, price: quote.price, asOf: quote.asOf, estimated: Boolean(parseContract(clean)), changePercent };
  }

  /** Positions with the server's price, which the browser cannot derive for options and futures. */
  async listPositionsWithPrices(userId: string, accountId: string): Promise<PaperPositionDto[]> {
    const positions = await this.listPositions(userId, accountId);
    const stockOptRe = /^[A-Z0-9&-]+-\d{4}\d{2}\d{2}-\d+(?:\.\d+)?-(CE|PE)$/;
    return Promise.all(
      positions.map(async (p) => {
        if (p.quantity <= 0 || (!parseContract(p.symbol) && !stockOptRe.test(p.symbol))) return p;
        const quote = await this.quote(p.symbol).catch(() => null);
        if (!quote) return p;
        const invested = investedValue(p.symbol, p.quantity, p.averagePrice, p.marginRate);
        const marketValue = round2(invested + (quote.price - p.averagePrice) * p.quantity);
        return { ...p, lastPrice: quote.price, marketValue };
      }),
    );
  }

  /**
   * How much of a market share order the user's volume limit lets through. Exits and contracts always fill in
   * full, and so does a symbol with no volume for today: there is nothing to measure against.
   */
  private async fillableQuantity(
    userId: string,
    symbol: string,
    order: { orderType: 'MARKET' | 'LIMIT'; quantity: number; exitReason?: string; triggerPrice?: number },
  ): Promise<number> {
    if (order.orderType !== 'MARKET' || order.triggerPrice || order.exitReason || parseContract(symbol) || /-(CE|PE)$/.test(symbol)) return order.quantity;
    const share = (await this.prefModel?.findOne({ userId: new Types.ObjectId(userId) }))?.volumeSharePct;
    if (!share) return order.quantity;
    const now = new Date();
    const bars = await this.marketData.getCandles(symbol, '1d', new Date(now.getTime() - 4 * 86_400_000), now).catch(() => null);
    const bar = bars?.[bars.length - 1];
    const day = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
    if (!bar || !bar.volume || day(bar.time) !== day(now)) return order.quantity;
    const limit = Math.floor((bar.volume * share) / 100);
    if (limit < 1) {
      throw new BadRequestException({ code: 'VOLUME_TOO_LOW', message: `Not enough traded volume in ${symbol} to fill any of this order` });
    }
    return Math.min(order.quantity, limit);
  }

  /** True when the market is closed and this user lets such an order fill at the last price. */
  private async allowedAfterHours(userId: string, eligible: boolean): Promise<boolean> {
    if (!eligible || getNseMarketSession().open) return false;
    return (await this.prefModel?.findOne({ userId: new Types.ObjectId(userId) }))?.afterHoursOrders ?? false;
  }

  /** The user's own ceiling on what one paper buy may be worth. Sales are never held back. */
  private async assertWithinOrderLimit(userId: string, value: number): Promise<void> {
    const limit = (await this.prefModel?.findOne({ userId: new Types.ObjectId(userId) }))?.maxOrderValue;
    if (limit && value > limit) {
      const rupees = (n: number) => `₹${round2(n).toLocaleString('en-IN')}`;
      throw new BadRequestException({ code: 'ORDER_VALUE_TOO_HIGH', message: `Order value ${rupees(value)} is above your largest order of ${rupees(limit)}` });
    }
  }

  private async squareOffTime(userId: string): Promise<string> {
    return (await this.prefModel?.findOne({ userId: new Types.ObjectId(userId) }))?.intradaySquareOff ?? SQUARE_OFF_DEFAULT;
  }

  private async userCosts(userId: string, product?: 'NRML' | 'MIS'): Promise<OrderCosts> {
    const pref = await this.prefModel?.findOne({ userId: new Types.ObjectId(userId) });
    return {
      brokeragePerOrder: pref?.brokeragePerOrder,
      intradayBrokerage: pref?.intradayBrokerage,
      deliveryBrokeragePct: pref?.deliveryBrokeragePct,
      intradayBrokeragePct: pref?.intradayBrokeragePct,
      slippagePct: pref?.slippagePct,
      optionSlippagePct: pref?.optionSlippagePct,
      chargesModel: pref?.chargesModel,
      dpCharge: pref?.dpCharge,
      marginRate: pref?.futureMarginPct ? pref.futureMarginPct / 100 : undefined,
      product: product ?? pref?.defaultProduct,
    };
  }

  /** Charges and cash of a buy and of a sell, with the user's own brokerage, slippage and margin settings. */
  async estimateOrder(userId: string, order: { symbol: string; quantity: number; price: number; product?: 'NRML' | 'MIS' }): Promise<OrderEstimateDto> {
    const symbol = order.symbol.toUpperCase().trim();
    const costs = await this.userCosts(userId, order.product);
    const side = (direction: SetupDirection) => {
      const { charges, cashDelta } = this.computeOrderFill(direction, order.price, order.quantity, symbol, costs);
      return { charges, cash: Math.abs(cashDelta) };
    };
    return { margin: parseContract(symbol)?.kind === 'FUTURE', buy: side(SetupDirection.BUY), sell: side(SetupDirection.SELL) };
  }

  computeOrderFill(
    side: SetupDirection,
    requestedPrice: number,
    quantity: number,
    symbol = '',
    costs: OrderCosts = {},
  ) {
    const rates = costRates(symbol);
    const isOption = parseContract(symbol)?.kind === 'OPTION' || /-\d{8}-\d+(\.\d+)?-(CE|PE)$/.test(symbol);
    const ownPct = (isOption ? costs.optionSlippagePct : undefined) ?? costs.slippagePct;
    const slippageRate = ownPct == null ? rates.slippage : ownPct / 100;
    const slippage = round2(requestedPrice * slippageRate);
    const fillPrice = side === SetupDirection.BUY ? round2(requestedPrice + slippage) : round2(requestedPrice - slippage);
    const turnover = round2(fillPrice * quantity);
    // The depository charges for taking shares out of the account, so only a share sale pays it.
    const isShare = !parseContract(symbol) && !/-\d{8}-\d+(\.\d+)?-(CE|PE)$/.test(symbol);
    const intraday = costs.product === 'MIS';
    // Intraday shares never reach the demat account.
    const dpCharge = side === SetupDirection.SELL && isShare && !intraday ? (costs.dpCharge ?? 0) : 0;
    const segment = isOption ? 'OPTION' : parseContract(symbol) ? 'FUTURE' : intraday ? 'INTRADAY' : 'DELIVERY';
    const flat = (intraday ? costs.intradayBrokerage : undefined) ?? costs.brokeragePerOrder ?? 20;
    const pct = segment === 'OPTION' ? undefined : segment === 'DELIVERY' ? costs.deliveryBrokeragePct : costs.intradayBrokeragePct;
    const brokerage = pct == null ? flat : Math.min(round2((turnover * pct) / 100), flat);
    const fees = costs.chargesModel === 'ITEMISED'
      ? statutoryCharges(segment, side === SetupDirection.BUY ? 'BUY' : 'SELL', turnover, brokerage)
      : turnover * rates.charge; // one simulated rate for STT, exchange fees and GST
    const charges = round2(brokerage + dpCharge + fees);
    // A future blocks margin instead of its full value; a SELL is settled against the average cost in placeOrder.
    const value = parseContract(symbol)?.kind === 'FUTURE' ? round2(turnover * (costs.marginRate ?? FUTURE_MARGIN_RATE)) : turnover;
    const cashDelta = side === SetupDirection.BUY ? round2(-(value + charges)) : round2(value - charges);
    return { slippage, fillPrice, charges, cashDelta };
  }

  async submitOrder(
    userId: string,
    payload: {
      accountId: string;
      symbol: string;
      side: SetupDirection;
      orderType: 'MARKET' | 'LIMIT';
      quantity: number;
      requestedPrice: number;
      clientOrderId: string;
      /** Makes this a stop order: it waits for this price before it trades or becomes a limit order. */
      triggerPrice?: number;
      feedFreshness?: DataFreshness;
      stopLoss?: number;
      targetPrice?: number;
      /** Price the trailing steps are measured against; defaults to targetPrice. */
      trailTarget?: number;
      trailingSl?: boolean;
      product?: 'NRML' | 'MIS';
      exitReason?: string;
      labStrategy?: string;
      entryReason?: PaperEntryReason;
      /** Tip buys only: targets before the final one, and the percent of the position sold at each. */
      bookAt?: Array<{ price: number; pct: number }>;
      /** How the stop moves at those targets; TARGETS when not given. */
      trailRule?: TrailRule;
      /** The stop follows the best price seen, this many percent below it. */
      trailPct?: number;
    },
    /** `manual` marks an order the user placed from the app, as opposed to one a rule or bot placed. */
    { manual = false }: { manual?: boolean } = {},
  ): Promise<PaperOrderDto> {
    // A stop order's price is its trigger until it trades.
    if (payload.triggerPrice && payload.orderType === 'MARKET') payload = { ...payload, requestedPrice: payload.triggerPrice };
    const afterHours = await this.allowedAfterHours(userId, manual && payload.orderType === 'MARKET' && !payload.triggerPrice);
    if (!afterHours) this.assertMarketOpen();
    // The client's feedFreshness is ignored (D4); only the server's quote check counts.
    let executionRefPrice = payload.requestedPrice;
    if (payload.orderType === 'MARKET' && !payload.triggerPrice) {
      const liveQuote = await this.assertFreshQuote(payload.symbol, afterHours);
      // Always execute MARKET orders at the live server price (keep requestedPrice in unit test mocks where source==='TEST')
      if (liveQuote.source !== 'TEST' && liveQuote.price > 0) {
        executionRefPrice = round2(liveQuote.price);
      }
    }

    const account = await this.getOwnedAccount(userId, payload.accountId);
    const existing = await this.orderModel.findOne({
      accountId: account._id,
      clientOrderId: payload.clientOrderId,
    });
    if (existing) return this.resolveIdempotentOrder(existing, payload);
    const deskSquareOff = comeBackDeskOf(account).squareOff;
    if (payload.side === SetupDirection.BUY && isDeskOrder(payload.clientOrderId) && pastDayEnd(new Date(), deskSquareOff)) {
      throw new BadRequestException({ code: 'DESK_CLOSED', message: `ComeBack takes no new buys from ${deskSquareOff} IST; its positions are being sold for the day` });
    }

    if (payload.side === SetupDirection.BUY && payload.product === 'MIS') {
      const cutoff = await this.squareOffTime(userId);
      if (pastSquareOff(new Date(), cutoff)) {
        throw new BadRequestException({ code: 'INTRADAY_CLOSED', message: `Intraday (MIS) buys stop at ${cutoff} IST; positions are being squared off` });
      }
    }

    const normalizedSymbol = payload.symbol.toUpperCase().trim();
    await this.assertContractAllowed(normalizedSymbol, payload);
    if (payload.triggerPrice) await this.assertTrigger(normalizedSymbol, payload.side, payload.orderType, payload.triggerPrice, payload.requestedPrice);
    // Only the filled part is traded; the rest of the request is dropped.
    const quantity = await this.fillableQuantity(userId, normalizedSymbol, payload);
    const requestedQuantity = quantity < payload.quantity ? payload.quantity : undefined;

    let entryPrice: number | undefined;
    // An exit belongs to the position it closes, whatever the user's default is today.
    let product = payload.product;
    if (payload.side === SetupDirection.SELL) {
      const positions = await this.listPositions(userId, account._id.toString());
      const position = positions.find((p) => p.symbol === normalizedSymbol);
      entryPrice = position?.averagePrice;
      product ??= position?.product;
      const held = position?.quantity ?? 0;
      const available = availableQuantity(held, await this.pendingSellQuantity(account._id, normalizedSymbol));
      if (available < quantity) {
        throw new BadRequestException({
          code: 'INSUFFICIENT_HOLDINGS',
          message: `Cannot sell ${payload.quantity} ${normalizedSymbol}; only ${available} available`,
        });
      }
    }

    if (payload.side === SetupDirection.BUY) await this.assertWithinOrderLimit(userId, executionRefPrice * quantity);

    const costs = await this.userCosts(userId, product);
    // Kept on a futures buy, so that a later change of the setting never changes what the position releases.
    const marginRate =
      payload.side === SetupDirection.BUY && parseContract(normalizedSymbol)?.kind === 'FUTURE' ? (costs.marginRate ?? FUTURE_MARGIN_RATE) : undefined;
    const { slippage, fillPrice, charges, cashDelta } = this.computeOrderFill(
      payload.side,
      executionRefPrice,
      quantity,
      normalizedSymbol,
      costs,
    );

    const availableCash = round2(account.cashBalance - (account.reservedCash ?? 0));
    if (payload.side === SetupDirection.BUY && availableCash + cashDelta < 0) {
      throw new BadRequestException({
        code: 'INSUFFICIENT_VIRTUAL_CASH',
        message: 'Insufficient available virtual cash balance for simulated order',
      });
    }

    const order = await this.placeOrder(userId, account, { ...payload, product, quantity, requestedQuantity, marginRate }, normalizedSymbol, { fillPrice, slippage, charges, cashDelta });
    if (entryPrice !== undefined && order.status === 'FILLED') await this.journalSale(userId, order, entryPrice);
    return order;
  }

  /** A closed paper trade goes into the journal by itself. A journal failure never undoes the trade. */
  private async journalSale(userId: string, order: PaperOrderDto, entryPrice: number): Promise<void> {
    if (!this.journal) return;
    try {
      await this.journal.importPaper(userId, {
        paperTradeRef: order.id,
        symbol: order.symbol,
        direction: SetupDirection.BUY,
        entryPrice,
        exitPrice: order.fillPrice ?? order.requestedPrice,
        quantity: order.quantity,
        charges: order.charges,
        notes: `Paper trade, added automatically${order.exitReason ? ` (exit: ${order.exitReason})` : ''}. Charges are for the sell only.`,
      });
    } catch (err) {
      this.logger.warn(`journal entry for paper order ${order.id} failed: ${(err as Error).message}`);
    }
  }

  /** A trigger already passed would trade at once, which is not what a stop order is for. */
  private async assertTrigger(symbol: string, side: SetupDirection, orderType: 'MARKET' | 'LIMIT', trigger: number, limit: number): Promise<void> {
    const { price } = await this.assertFreshQuote(symbol);
    const buying = side === SetupDirection.BUY;
    let problem: string | null = null;
    if (buying ? trigger <= price : trigger >= price) {
      problem = `A ${buying ? 'buy' : 'sell'} trigger must be ${buying ? 'above' : 'below'} the current price of ₹${round2(price)}`;
    } else if (orderType === 'LIMIT' && (buying ? limit < trigger : limit > trigger)) {
      problem = `A ${buying ? 'buy' : 'sell'} stop-limit needs a limit price at or ${buying ? 'above' : 'below'} its trigger`;
    }
    if (problem) throw new BadRequestException({ code: 'INVALID_TRIGGER', message: problem });
  }

  /** Index options, futures, and stock options: a BUY must be in whole lots. */
  private async assertContractAllowed(
    symbol: string,
    payload: { side: SetupDirection; orderType: 'MARKET' | 'LIMIT'; quantity: number },
  ): Promise<void> {
    const clean = symbol.toUpperCase().trim();
    const contract = parseContract(clean);
    if (contract) {
      let problem: string | null = null;
      if (payload.side === SetupDirection.BUY) {
        const spot = await this.marketData.getQuote(contract.underlying);
        problem = spot ? contractProblem(contract, payload.quantity, spot.price, new Date()) : 'Index level unavailable';
      }
      if (problem) throw new BadRequestException({ code: 'INVALID_CONTRACT', message: problem });
      return;
    }

    const stockOpt = /^([A-Z0-9&-]+)-(\d{4})(\d{2})(\d{2})-(\d+(?:\.\d+)?)-(CE|PE)$/.exec(clean);
    if (stockOpt) {
      if (payload.side === SetupDirection.BUY && this.nseOptionChain) {
        const lotSize = await this.nseOptionChain.getLotSize(stockOpt[1]).catch(() => 1);
        if (lotSize > 1 && payload.quantity % lotSize !== 0) {
          throw new BadRequestException({
            code: 'INVALID_CONTRACT',
            message: `${stockOpt[1]} options must be traded in whole lots of ${lotSize} (got ${payload.quantity})`,
          });
        }
      }
    }
  }

  /**
   * MARKET and LIMIT orders share one transaction: re-read the account, check cash or holdings against that read,
   * write the order, and bump the account version. The version bump makes concurrent orders on one account
   * serialise, so two LIMIT orders can no longer both reserve the same cash.
   */
  private async placeOrder(
    userId: string,
    account: PaperAccountDocument,
    payload: Parameters<PaperTradingService['submitOrder']>[1] & { requestedQuantity?: number; marginRate?: number },
    normalizedSymbol: string,
    fill: { fillPrice: number; slippage: number; charges: number; cashDelta: number },
  ): Promise<PaperOrderDto> {
    const isMarket = payload.orderType === 'MARKET' && !payload.triggerPrice;
    const reservedCash = !isMarket && payload.side === SetupDirection.BUY ? Math.abs(fill.cashDelta) : 0;
    const reservedUnits = !isMarket && payload.side === SetupDirection.SELL ? payload.quantity : 0;
    const session = await this.accountModel.db.startSession();
    let order: PaperOrderDocument | undefined;
    try {
      await session.withTransaction(async () => {
        const fresh = await this.accountModel.findById(account._id, null, { session });
        if (!fresh) {
          throw new NotFoundException({ code: 'PAPER_ACCOUNT_NOT_FOUND', message: 'Account not found' });
        }
        await this.assertDailyRiskAllowed(userId, account._id, payload.side, normalizedSymbol, session);
        // Returns margin plus the profit or loss for a future; unchanged for everything else.
        let cashDelta = fill.cashDelta;
        if (payload.side === SetupDirection.SELL) {
          const positions = await this.computePositions(account._id, session);
          const position = positions.find((p) => p.symbol === normalizedSymbol);
          const held = position?.quantity ?? 0;
          if (position && parseContract(normalizedSymbol)?.kind === 'FUTURE') {
            cashDelta = round2(
              investedValue(normalizedSymbol, payload.quantity, position.averagePrice, position.marginRate) +
                (fill.fillPrice - position.averagePrice) * payload.quantity -
                fill.charges,
            );
          }
          const pending = await this.pendingSellQuantity(account._id, normalizedSymbol, session);
          const available = availableQuantity(held, pending);
          if (available < payload.quantity) {
            throw new BadRequestException({
              code: 'INSUFFICIENT_HOLDINGS',
              message: `Cannot sell ${payload.quantity} ${normalizedSymbol}; only ${available} available`,
            });
          }
        } else {
          // Same test for MARKET (cash debited now) and LIMIT (cash reserved): fill.cashDelta is negative for BUY.
          const availableCash = round2(fresh.cashBalance - (fresh.reservedCash ?? 0));
          if (availableCash + fill.cashDelta < 0) {
            throw new BadRequestException({
              code: 'INSUFFICIENT_VIRTUAL_CASH',
              message: 'Insufficient available virtual cash balance for simulated order',
            });
          }
        }

        const [created] = await this.orderModel.create(
          [
            {
              accountId: account._id,
              userId: account.userId,
              symbol: normalizedSymbol,
              side: payload.side,
              orderType: payload.orderType,
              triggerPrice: payload.triggerPrice,
              quantity: payload.quantity,
              requestedPrice: payload.requestedPrice,
              clientOrderId: payload.clientOrderId,
              ...(isMarket ? { fillPrice: fill.fillPrice } : {}),
              slippage: fill.slippage,
              charges: fill.charges,
              stopLoss: payload.stopLoss,
              initialStop: payload.stopLoss,
              targetPrice: payload.targetPrice,
              trailTarget: payload.trailTarget,
              trailingSl: Boolean(payload.trailingSl),
              trailPct: payload.trailPct,
              booking: isMarket ? bookingSteps(fresh, payload, normalizedSymbol, fill.fillPrice) : undefined,
              ...(!isMarket && payload.side === SetupDirection.BUY && payload.bookAt?.length ? { bookAt: payload.bookAt, trailRule: payload.trailRule } : {}),
              product: payload.product,
              requestedQuantity: payload.requestedQuantity,
              marginRate: payload.marginRate,
              exitReason: payload.exitReason,
              labStrategy: payload.labStrategy,
              entryReason: payload.entryReason,
              status: isMarket ? 'FILLED' : 'PENDING',
              reservedAmount: isMarket ? 0 : reservedCash || reservedUnits,
            },
          ],
          { session },
        );
        order = created;

        const update: Record<string, Record<string, number>> = { $inc: { version: 1 } };
        if (isMarket) {
          await this.ledgerModel.create(
            [
              {
                accountId: account._id,
                orderId: created._id,
                fillKey: `${account._id.toString()}:${created._id.toString()}:1`,
                cashDelta,
                charges: fill.charges,
                description: `SIMULATED ${payload.side} ${payload.quantity} ${normalizedSymbol} @ ${fill.fillPrice}`,
              },
            ],
            { session },
          );
          const realizedPnl =
            payload.side === SetupDirection.SELL
              ? round2((await this.computePositions(account._id, session)).reduce((t, p) => t + p.realizedPnl, 0))
              : fresh.realizedPnl;
          update.$set = {
            cashBalance: round2(fresh.cashBalance + cashDelta),
            totalChargesPaid: round2(fresh.totalChargesPaid + fill.charges),
            realizedPnl,
          };
        } else if (reservedCash > 0) {
          update.$set = { reservedCash: round2((fresh.reservedCash ?? 0) + reservedCash) };
        }

        const result = await this.accountModel.updateOne({ _id: account._id, version: fresh.version }, update, { session });
        if (result.matchedCount === 0) {
          throw new ConflictException({
            code: 'PAPER_ACCOUNT_CONCURRENT_UPDATE',
            message: 'Account changed while the order was being placed; retry',
          });
        }
      });
    } catch (error) {
      if (!this.isDuplicateKeyError(error)) throw error;
      const existing = await this.orderModel.findOne({ accountId: account._id, clientOrderId: payload.clientOrderId });
      if (!existing) throw error;
      return this.resolveIdempotentOrder(existing, payload);
    } finally {
      await session.endSession();
    }

    const dto = this.toOrderDto(order as PaperOrderDocument);
    this.realtime?.emitToUser(userId, 'paper.order.updated', dto);
    return dto;
  }

  /**
   * Phase 2 D5: daily loss limit (IST day) and max open positions, checked in the order transaction.
   * They apply to BUY only. A SELL can only reduce a long (holdings are checked separately), and blocking it
   * would leave a losing position with no stop-loss once the daily limit is hit.
   */
  private async assertDailyRiskAllowed(
    userId: string,
    accountId: Types.ObjectId,
    side: SetupDirection,
    symbol: string,
    session: ClientSession,
  ): Promise<void> {
    if (side !== SetupDirection.BUY) return;
    const settings = await this.risk.getSettings(userId);
    const fills = await this.orderModel.find({ accountId, status: 'FILLED' }, null, { session }).sort({ createdAt: 1 });
    const loss = realisedLossToday(fills, new Date());
    if (settings.dailyLossLimit > 0 && loss >= settings.dailyLossLimit) {
      throw new ForbiddenException({
        code: 'DAILY_LOSS_LIMIT_REACHED',
        message: 'Daily loss limit reached; new buys are blocked until the next IST trading day',
      });
    }
    const open = (await this.computePositions(accountId, session)).filter((p) => p.quantity > 0);
    const alreadyHeld = open.some((p) => p.symbol === symbol);
    if (!alreadyHeld && open.length >= settings.maxOpenPositions) {
      throw new BadRequestException({
        code: 'MAX_OPEN_POSITIONS_REACHED',
        message: `Maximum of ${settings.maxOpenPositions} open positions reached`,
      });
    }
  }

  /**
   * Fills waiting LIMIT and stop orders whose price has been reached. Each is good for the IST day it was
   * placed; an older one is cancelled, which releases the money it held back.
   */
  async fillPendingLimitOrders(): Promise<void> {
    await this.expireLimitOrders();
    try {
      this.assertMarketOpen();
    } catch {
      return;
    }
    const waiting = await this.orderModel
      .find({ status: 'PENDING', createdAt: { $gte: istDayStart(new Date()) } })
      .sort({ createdAt: 1 });
    for (const order of waiting) {
      try {
        const contract = parseContract(order.symbol);
        if (order.side === SetupDirection.BUY && contract && dueForExpiryExit(contract, new Date())) {
          await this.cancelPendingOrder(order._id, 'The contract expired');
          continue;
        }
        // An intraday buy filled after the square-off time would be sold straight back.
        if (order.side === SetupDirection.BUY && order.product === 'MIS' && pastSquareOff(new Date(), await this.squareOffTime(order.userId.toString()))) {
          const cancelled = await this.cancelPendingOrder(order._id, 'Intraday (MIS) buys stopped for the day');
          if (cancelled) this.realtime?.emitToUser(cancelled.userId.toString(), 'paper.order.updated', this.toOrderDto(cancelled));
          continue;
        }
        const { price } = await this.assertFreshQuote(order.symbol);
        const buying = order.side === SetupDirection.BUY;
        if (order.triggerPrice && !order.triggeredAt) {
          if (buying ? price < order.triggerPrice : price > order.triggerPrice) continue;
          // A stop order trades at the market; a stop-limit starts waiting for its limit.
          if (order.orderType === 'MARKET') {
            await this.fillLimitOrder(order, round2(price), true);
            continue;
          }
          order.triggeredAt = new Date();
          await this.orderModel.updateOne({ _id: order._id }, { $set: { triggeredAt: order.triggeredAt } });
        }
        const reached = buying ? price <= order.requestedPrice : price >= order.requestedPrice;
        if (reached) await this.fillLimitOrder(order, round2(price));
      } catch (err) {
        this.logger.warn(`limit order ${order._id.toString()} not filled: ${(err as Error).message}`);
      }
    }
  }

  private async expireLimitOrders(): Promise<void> {
    const old = await this.orderModel.find({ status: 'PENDING', createdAt: { $lt: istDayStart(new Date()) } });
    for (const order of old) {
      try {
        const cancelled = await this.cancelPendingOrder(order._id, 'Not filled on its day');
        if (cancelled) this.realtime?.emitToUser(cancelled.userId.toString(), 'paper.order.updated', this.toOrderDto(cancelled));
      } catch (err) {
        this.logger.warn(`limit order ${order._id.toString()} not expired: ${(err as Error).message}`);
      }
    }
  }

  /** atMarket: the owner asked to buy now, so it trades like a market order rather than at the limit. */
  private async fillLimitOrder(order: PaperOrderDocument, price: number, atMarket = false): Promise<PaperOrderDto | undefined> {
    const userId = order.userId.toString();
    // A limit order never pays slippage: it trades at the market price, which is at or better than the limit.
    const costs = { ...(await this.userCosts(userId, order.product)), ...(atMarket ? {} : { slippagePct: 0, optionSlippagePct: 0 }) };
    // A future keeps the margin rate it was ordered with.
    if (order.marginRate !== undefined) costs.marginRate = order.marginRate;
    const fill = this.computeOrderFill(order.side, price, order.quantity, order.symbol, costs);
    const session = await this.accountModel.db.startSession();
    let filled: PaperOrderDocument | null = null;
    let entryPrice: number | undefined;
    try {
      await session.withTransaction(async () => {
        filled = null;
        const account = await this.accountModel.findById(order.accountId, null, { session });
        if (!account) return;
        let cashDelta = fill.cashDelta;
        if (order.side === SetupDirection.SELL) {
          const position = (await this.computePositions(account._id, session)).find((p) => p.symbol === order.symbol);
          if (!position || position.quantity < order.quantity) return;
          entryPrice = position.averagePrice;
          if (parseContract(order.symbol)?.kind === 'FUTURE') {
            cashDelta = round2(
              investedValue(order.symbol, order.quantity, position.averagePrice, position.marginRate) +
                (fill.fillPrice - position.averagePrice) * order.quantity -
                fill.charges,
            );
          }
        } else {
          await this.assertDailyRiskAllowed(userId, account._id, order.side, order.symbol, session);
          // At market the price can be above what was set aside, so the other reservations must stay covered.
          const others = atMarket ? (account.reservedCash ?? 0) - (order.reservedAmount ?? 0) : 0;
          if (account.cashBalance - others + cashDelta < 0) return;
        }

        filled = (await this.orderModel.findOneAndUpdate(
          { _id: order._id, status: 'PENDING' },
          { $set: { booking: order.side === SetupDirection.BUY ? bookingSteps(account, { side: order.side, clientOrderId: order.clientOrderId ?? '', quantity: order.quantity, targetPrice: order.targetPrice, bookAt: order.bookAt, trailRule: order.trailRule }, order.symbol, fill.fillPrice) : undefined, status: 'FILLED', fillPrice: fill.fillPrice, slippage: fill.slippage, charges: fill.charges, reservedAmount: 0, filledAt: new Date(), ...(atMarket ? { orderType: 'MARKET' } : {}) } },
          { new: true, session },
        )) as PaperOrderDocument | null;
        if (!filled) return;
        await this.ledgerModel.create(
          [
            {
              accountId: account._id,
              orderId: order._id,
              fillKey: `${account._id.toString()}:${order._id.toString()}:1`,
              cashDelta,
              charges: fill.charges,
              description: `SIMULATED ${order.side} ${order.quantity} ${order.symbol} @ ${fill.fillPrice}`,
            },
          ],
          { session },
        );
        const reserved = order.side === SetupDirection.BUY ? (order.reservedAmount ?? 0) : 0;
        const realizedPnl =
          order.side === SetupDirection.SELL
            ? round2((await this.computePositions(account._id, session)).reduce((t, p) => t + p.realizedPnl, 0))
            : account.realizedPnl;
        const result = await this.accountModel.updateOne(
          { _id: account._id, version: account.version },
          {
            $set: {
              cashBalance: round2(account.cashBalance + cashDelta),
              reservedCash: round2(Math.max(0, (account.reservedCash ?? 0) - reserved)),
              totalChargesPaid: round2(account.totalChargesPaid + fill.charges),
              realizedPnl,
            },
            $inc: { version: 1 },
          },
          { session },
        );
        if (result.matchedCount === 0) {
          throw new ConflictException({ code: 'PAPER_ACCOUNT_CONCURRENT_UPDATE', message: 'Account changed during the fill' });
        }
      });
    } finally {
      await session.endSession();
    }
    const done = filled as PaperOrderDocument | null;
    if (!done) return;
    const dto = this.toOrderDto(done);
    this.realtime?.emitToUser(userId, 'paper.order.updated', dto);
    this.alert(userId, order.triggerPrice ? 'Stop order filled' : atMarket ? 'Waiting order bought' : 'Limit order filled', `${order.side} ${order.quantity} ${order.symbol} at ₹${fill.fillPrice}`, 'FILLS');
    if (entryPrice !== undefined) await this.journalSale(userId, dto, entryPrice);
    return dto;
  }

  /** The caller's own buy order that is still waiting for its price. */
  private async waitingBuy(userId: string, orderId: string): Promise<PaperOrderDocument> {
    const order = Types.ObjectId.isValid(orderId) ? await this.orderModel.findById(orderId) : null;
    if (!order || order.userId.toString() !== userId) {
      throw new NotFoundException({ code: 'PAPER_ORDER_NOT_FOUND', message: 'Order not found' });
    }
    if (order.status !== 'PENDING' || order.side !== SetupDirection.BUY) {
      throw new ConflictException({ code: 'PAPER_ORDER_NOT_WAITING', message: 'This order is no longer waiting to buy' });
    }
    return order;
  }

  async fillOrderNow(userId: string, orderId: string): Promise<PaperOrderDto> {
    const order = await this.waitingBuy(userId, orderId);
    this.assertMarketOpen();
    const { price } = await this.assertFreshQuote(order.symbol);
    const filled = await this.fillLimitOrder(order, round2(price), true);
    if (!filled) {
      throw new BadRequestException({ code: 'INSUFFICIENT_VIRTUAL_CASH', message: 'Insufficient available virtual cash, or the order is no longer waiting' });
    }
    return filled;
  }

  /** Replaces the price, quantity, stop and target of a waiting buy. A level left out means none. */
  async amendOrder(
    userId: string,
    orderId: string,
    change: { quantity: number; requestedPrice: number; stopLoss?: number; targetPrice?: number },
  ): Promise<PaperOrderDto> {
    const order = await this.waitingBuy(userId, orderId);
    const { quantity, requestedPrice, stopLoss, targetPrice } = change;
    if (stopLoss !== undefined && stopLoss >= requestedPrice) {
      throw new BadRequestException({ code: 'INVALID_LEVELS', message: 'The stop-loss must be below the order price' });
    }
    if (targetPrice !== undefined && targetPrice <= requestedPrice) {
      throw new BadRequestException({ code: 'INVALID_LEVELS', message: 'The target must be above the order price' });
    }
    // A stop order is re-priced by its trigger; a stop-limit keeps its trigger and moves only the limit.
    const trigger = order.triggerPrice && order.orderType === 'MARKET' ? { triggerPrice: requestedPrice } : {};
    if (order.triggerPrice && !order.triggeredAt) {
      await this.assertTrigger(order.symbol, order.side, order.orderType, trigger.triggerPrice ?? order.triggerPrice, requestedPrice);
    }
    await this.assertWithinOrderLimit(userId, requestedPrice * quantity);
    const costs = await this.userCosts(userId, order.product);
    const reserve = Math.abs(this.computeOrderFill(order.side, requestedPrice, quantity, order.symbol, costs).cashDelta);
    const session = await this.accountModel.db.startSession();
    let amended: PaperOrderDocument | null = null;
    try {
      await session.withTransaction(async () => {
        const account = await this.accountModel.findById(order.accountId, null, { session });
        const current = await this.orderModel.findById(order._id, null, { session });
        if (!account || !current || current.status !== 'PENDING') {
          throw new ConflictException({ code: 'PAPER_ORDER_NOT_WAITING', message: 'This order is no longer waiting to buy' });
        }
        const others = (account.reservedCash ?? 0) - (current.reservedAmount ?? 0);
        if (account.cashBalance - others < reserve) {
          throw new BadRequestException({ code: 'INSUFFICIENT_VIRTUAL_CASH', message: 'Insufficient available virtual cash for this change' });
        }
        const levels = { stopLoss, initialStop: stopLoss, targetPrice, trailTarget: targetPrice };
        amended = (await this.orderModel.findOneAndUpdate(
          { _id: order._id, status: 'PENDING' },
          {
            $set: { ...trigger, quantity, requestedPrice, reservedAmount: reserve, ...Object.fromEntries(Object.entries(levels).filter(([, v]) => v !== undefined)) },
            $unset: Object.fromEntries(Object.entries(levels).filter(([, v]) => v === undefined).map(([k]) => [k, 1])),
          },
          { new: true, session },
        )) as PaperOrderDocument | null;
        const result = await this.accountModel.updateOne(
          { _id: account._id, version: account.version },
          { $set: { reservedCash: round2(others + reserve) }, $inc: { version: 1 } },
          { session },
        );
        if (result.matchedCount === 0) {
          throw new ConflictException({ code: 'PAPER_ACCOUNT_CONCURRENT_UPDATE', message: 'Account changed while the order was being changed; retry' });
        }
      });
    } finally {
      await session.endSession();
    }
    const dto = this.toOrderDto(amended as unknown as PaperOrderDocument);
    this.realtime?.emitToUser(userId, 'paper.order.updated', dto);
    return dto;
  }

  private async pendingSellQuantity(accountId: Types.ObjectId, symbol: string, session?: ClientSession): Promise<number> {
    const pending = await this.orderModel
      .find({ accountId, symbol, side: SetupDirection.SELL, status: 'PENDING' }, null, { session })
      .sort({ createdAt: 1 });
    return pending
      .filter((o) => o.side === SetupDirection.SELL && o.status === 'PENDING')
      .reduce((total, o) => total + o.quantity, 0);
  }

  private async releaseReservedCash(order: PaperOrderDocument): Promise<void> {
    const account = await this.accountModel.findById(order.accountId);
    if (!account) return;
    // Orders created before reservedAmount existed fall back to the original formula.
    const amount =
      order.reservedAmount ?? Math.abs(this.computeOrderFill(order.side, order.requestedPrice, order.quantity).cashDelta);
    account.reservedCash = round2(Math.max(0, (account.reservedCash ?? 0) - amount));
    account.version = (account.version ?? 1) + 1;
    await account.save();
  }

  /** Moves PENDING -> CANCELLED and releases any BUY reservation in one transaction; releases happen once. */
  private async cancelPendingOrder(orderId: Types.ObjectId, cancelReason?: string): Promise<PaperOrderDocument | null> {
    const session = await this.accountModel.db.startSession();
    let released: PaperOrderDocument | null = null;
    try {
      await session.withTransaction(async () => {
        released = (await this.orderModel.findOneAndUpdate(
          { _id: orderId, status: 'PENDING' },
          { $set: { status: 'CANCELLED', cancelReason } },
          { new: true, session },
        )) as PaperOrderDocument | null;
        if (!released || released.side !== SetupDirection.BUY) return;
        const order = released;
        const amount =
          order.reservedAmount ?? Math.abs(this.computeOrderFill(order.side, order.requestedPrice, order.quantity).cashDelta);
        const account = await this.accountModel.findById(order.accountId, null, { session });
        if (!account) return;
        const result = await this.accountModel.updateOne(
          { _id: account._id, version: account.version },
          {
            $set: { reservedCash: round2(Math.max(0, (account.reservedCash ?? 0) - amount)) },
            $inc: { version: 1 },
          },
          { session },
        );
        if (result.matchedCount === 0) {
          throw new ConflictException({
            code: 'PAPER_ACCOUNT_CONCURRENT_UPDATE',
            message: 'Account changed while the order was being cancelled; retry',
          });
        }
      });
    } finally {
      await session.endSession();
    }
    return released;
  }

  async listOrders(userId: string, accountId?: string): Promise<PaperOrderDto[]> {
    const filter: Record<string, unknown> = { userId: new Types.ObjectId(userId) };
    if (accountId && Types.ObjectId.isValid(accountId)) {
      filter.accountId = new Types.ObjectId(accountId);
    }
    const docs = await this.orderModel.find(filter).sort({ createdAt: -1 });
    const dtos = await this.withSetupReasons(docs.map((d) => this.toOrderDto(d)), docs);
    return dtos.map((dto, i) => ({ ...dto, source: sourceOf(docs[i], dto.why?.strategy) }));
  }

  /** Auto buys made before the reason was saved on the order still point to their setup. */
  private async withSetupReasons(dtos: PaperOrderDto[], docs: PaperOrderDocument[]): Promise<PaperOrderDto[]> {
    if (!this.setupModel) return dtos;
    const setupIds = docs.map((d) =>
      d.side === SetupDirection.BUY && !d.entryReason && !d.labStrategy && d.clientOrderId?.startsWith('auto-')
        ? d.clientOrderId.split('-').pop()
        : undefined,
    );
    const wanted = setupIds.filter((id): id is string => Boolean(id && Types.ObjectId.isValid(id)));
    if (wanted.length === 0) return dtos;
    const setups = await this.setupModel.find({ _id: { $in: wanted } });
    const byId = new Map(setups.map((s) => [String(s._id), s]));
    return dtos.map((dto, i) => {
      const setup = byId.get(setupIds[i] ?? '');
      return setup ? { ...dto, why: setupReason(setup, []) } : dto;
    });
  }

  async cancelOrder(userId: string, orderId: string): Promise<PaperOrderDto> {
    if (!Types.ObjectId.isValid(orderId)) {
      throw new NotFoundException({ code: 'PAPER_ORDER_NOT_FOUND', message: 'Order not found' });
    }
    let order = await this.orderModel.findById(orderId);
    if (!order || order.userId.toString() !== userId) {
      throw new NotFoundException({ code: 'PAPER_ORDER_NOT_FOUND', message: 'Order not found' });
    }
    if (order.status === 'FILLED') {
      throw new ConflictException({
        code: 'PAPER_ORDER_ALREADY_FILLED',
        message: 'Completed paper orders cannot be cancelled',
      });
    }
    const latest = (order.status === 'PENDING'
      ? ((await this.cancelPendingOrder(order._id)) ?? (await this.orderModel.findById(order._id)) ?? order)
      : order) as unknown as PaperOrderDocument;
    const dto = this.toOrderDto(latest);
    this.realtime?.emitToUser(userId, 'paper.order.updated', dto);
    return dto;
  }

  /** Replaces the stop-loss and target watched on an open position. A missing level means none. */
  async setLevels(
    userId: string,
    accountId: string,
    symbol: string,
    levels: { stopLoss?: number | null; targetPrice?: number | null },
  ): Promise<PaperOrderDto> {
    await this.getOwnedAccount(userId, accountId);
    const name = symbol.trim().toUpperCase();
    const orders = await this.orderModel.find({ accountId: new Types.ObjectId(accountId), symbol: name, status: 'FILLED' }).sort({ createdAt: 1 });

    // The buys that make up the position held now.
    let held = 0;
    let open: typeof orders = [];
    for (const order of orders) {
      held += order.side === 'BUY' ? order.quantity : -order.quantity;
      if (order.side === 'BUY') open.push(order);
      if (held <= 0) open = [];
    }
    const latest = open[open.length - 1];
    if (!latest) throw new NotFoundException({ code: 'PAPER_POSITION_NOT_FOUND', message: `No open position in ${name}` });

    const stopLoss = levels.stopLoss ?? undefined;
    const targetPrice = levels.targetPrice ?? undefined;
    if (stopLoss !== undefined || targetPrice !== undefined) {
      // A level already passed would sell at once.
      const price = (await this.quote(name))?.price;
      if (!price) throw new ConflictException({ code: 'PAPER_QUOTE_UNAVAILABLE', message: `No price for ${name} right now` });
      if (stopLoss !== undefined && stopLoss >= price) {
        throw new BadRequestException({ code: 'PAPER_LEVEL_INVALID', message: `The stop-loss must be below the current price ₹${round2(price)}` });
      }
      if (targetPrice !== undefined && targetPrice <= price) {
        throw new BadRequestException({ code: 'PAPER_LEVEL_INVALID', message: `The target must be above the current price ₹${round2(price)}` });
      }
    } else {
      // Otherwise an older buy's levels would take over.
      await this.orderModel.updateMany({ _id: { $in: open.map((o) => o._id) } }, { $unset: { stopLoss: 1, targetPrice: 1, trailTarget: 1 } });
    }
    // Levels set by hand replace any planned part sales.
    await this.orderModel.updateMany({ _id: { $in: open.map((o) => o._id) } }, { $unset: { booking: 1 } });
    latest.booking = undefined;

    latest.stopLoss = stopLoss;
    latest.targetPrice = targetPrice;
    latest.trailTarget = targetPrice;
    await latest.save();
    const dto = this.toOrderDto(latest);
    this.realtime?.emitToUser(userId, 'paper.order.updated', dto);
    return dto;
  }

  /** Compares the stored virtual cash with initial balance plus every ledger cash delta (Review: ledger integrity). */
  async reconcile(
    userId: string,
    accountId: string,
  ): Promise<{ accountId: string; expectedCash: number; actualCash: number; balanced: boolean }> {
    const account = await this.getOwnedAccount(userId, accountId);
    const entries = await this.ledgerModel.find({ accountId: account._id });
    const expectedCash = reconcileAccount(account.initialBalance, entries.map((e) => e.cashDelta));
    const actualCash = round2(account.cashBalance);
    return {
      accountId: account._id.toString(),
      expectedCash,
      actualCash,
      balanced: expectedCash === actualCash,
    };
  }

  /**
   * Manual close of one open long (P8). A MARKET sell of the full held quantity at the fresh quote,
   * through submitOrder, so the stale-quote, daily-risk and holdings rules all apply again.
   * The idempotency key is scoped to the symbol, so the same key on another symbol is a new request.
   */
  async closePosition(
    userId: string,
    accountId: string,
    symbol: string,
    idempotencyKey: string,
    exitReason = 'MANUAL_CLOSE',
    quantity?: number,
    options: { manual?: boolean; product?: 'NRML' | 'MIS' } = {},
  ): Promise<PaperOrderDto> {
    const normalizedSymbol = symbol.toUpperCase().trim();
    const positions = await this.listPositions(userId, accountId);
    const held = positions.find((p) => p.symbol === normalizedSymbol)?.quantity ?? 0;
    // A stop, target, square-off or expiry exit must not be held up by the user's own waiting sell.
    if (held > 0 && exitReason !== 'MANUAL_CLOSE') {
      const waiting = await this.orderModel.find({ accountId: new Types.ObjectId(accountId), symbol: normalizedSymbol, side: SetupDirection.SELL, status: 'PENDING' }).sort({ createdAt: 1 });
      for (const order of waiting) await this.cancelPendingOrder(order._id, 'Sold by an automatic exit');
    }
    if (held <= 0) {
      throw new NotFoundException({ code: 'POSITION_NOT_FOUND', message: 'No open position for this symbol' });
    }
    const selling = quantity ?? held;
    if (selling !== held) await this.assertPartialExit(normalizedSymbol, selling, held);
    // assertFreshQuote inside submitOrder throws STALE_FEED for a missing quote, so the ?? 0 is never used.
    const quote = await this.quote(normalizedSymbol);
    return this.submitOrder(userId, {
      accountId,
      symbol: normalizedSymbol,
      side: SetupDirection.SELL,
      orderType: 'MARKET',
      quantity: selling,
      requestedPrice: quote?.price ?? 0,
      clientOrderId: `close-${normalizedSymbol}-${idempotencyKey}`,
      exitReason,
      product: options.product,
    }, { manual: options.manual });
  }

  /** Part of a position may be sold in whole units, and a contract's part in whole lots. */
  private async assertPartialExit(symbol: string, quantity: number, held: number): Promise<void> {
    let problem: string | null = null;
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > held) {
      problem = `Sell between 1 and ${held}`;
    } else {
      const contract = parseContract(symbol);
      const stockOption = /^([A-Z0-9&-]+)-\d{8}-\d+(?:\.\d+)?-(CE|PE)$/.exec(symbol);
      const lotSize = contract
        ? INDEX_CONTRACTS[contract.underlying].lotSize
        : stockOption && this.nseOptionChain
          ? await this.nseOptionChain.getLotSize(stockOption[1]).catch(() => 1)
          : 1;
      if (quantity % lotSize !== 0) problem = `Sell in whole lots of ${lotSize}, or the whole position`;
    }
    if (problem) throw new BadRequestException({ code: 'INVALID_QUANTITY', message: problem });
  }

  /** Kept in the app's alert list (which also drives browser push) and sent to the phone. */
  private alert(userId: string, title: string, message: string, category: AlertCategory): void {
    void this.notifications
      ?.create({ userId: new Types.ObjectId(userId), title, message, read: false, category })
      .catch((err: Error) => this.logger.warn(`alert not stored: ${err.message}`));
    void this.messaging?.notify(userId, title, message, category);
  }

  private readonly warned = new Set<string>();

  private warnOncePerDay(userId: string, symbol: string, reason: string): void {
    const key = `${userId}|${symbol}|${istDayStart(new Date()).getTime()}`;
    if (this.warned.has(key)) return;
    this.warned.add(key);
    this.alert(userId, `${symbol}: check this holding`, reason, 'TRADES');
  }

  private singleFlight<T>(running: Map<string, Promise<T>>, key: string, work: () => Promise<T>): Promise<T> {
    const current = running.get(key);
    if (current) return current;
    const next = work().finally(() => running.delete(key));
    running.set(key, next);
    return next;
  }

  /**
   * AI-managed stop-loss, trailing stop and target booking across open positions on fresh quotes.
   * The stop moves to cost-covering breakeven at +45% progress to the trail target (T1 for auto trades)
   * and locks 70% of profit at +75%.
   */
  async evaluateTrailingExits(userId: string, accountId: string): Promise<ExitEvaluation> {
    this.assertMarketOpen();
    await this.getOwnedAccount(userId, accountId);
    return this.singleFlight(this.runningExits, accountId, async () => {
      const result = await this.runExitEvaluation(userId, accountId);
      for (const exit of result.closed) {
        const outcome = exit.pnl === undefined ? '' : `, about ${exit.pnl < 0 ? '-' : '+'}₹${Math.abs(exit.pnl)}`;
        this.alert(userId, 'Paper position closed', `${exit.symbol} at ₹${exit.exitPrice} (${paperExitText(exit.reason)})${outcome}`, 'FILLS');
      }
      return result;
    });
  }

  private async runExitEvaluation(userId: string, accountId: string): Promise<ExitEvaluation> {
    const open = (await this.listPositions(userId, accountId)).filter((p) => p.quantity > 0);
    const result: ExitEvaluation = { checked: open.length, updatedStops: [], closed: [], errors: [] };
    const squareOff = await this.squareOffTime(userId);
    const deskSquareOff = comeBackDeskOf(await this.getOwnedAccount(userId, accountId)).squareOff;
    const pref = await this.prefModel?.findOne({ userId: new Types.ObjectId(userId) });
    const watchMargin = Boolean(pref?.closeOnShortfall);
    const marginRate = pref?.futureMarginPct ? pref.futureMarginPct / 100 : FUTURE_MARGIN_RATE;

    for (const pos of open) {
      // One failing symbol (stale feed, rejected order) must not leave the others unprotected.
      try {
        const orders = await this.orderModel
          .find({ accountId: new Types.ObjectId(accountId), symbol: pos.symbol, status: 'FILLED' })
          .sort({ createdAt: 1 });
        const protector = protectiveOrder(orders);
        const contract = parseContract(pos.symbol);
        const expiring = contract !== null && dueForExpiryExit(contract, new Date());
        const intraday = Math.min(intradayDue(orders, new Date(), squareOff), pos.quantity);
        const marginWatched = watchMargin && contract?.kind === 'FUTURE';
        if (!protector && !expiring && !intraday && !marginWatched) continue;

        const ruleExit = protector?.labStrategy
          ? Boolean(await this.lab?.exitDue(protector.labStrategy, pos.symbol, protector.createdAt))
          : false;

        const quote = await this.quote(pos.symbol);
        if (!quote || quote.price <= 0 || this.isStale(quote)) {
          result.errors.push({ symbol: pos.symbol, reason: 'No fresh quote' });
          continue;
        }
        const ltp = round2(quote.price);

        const sl = protector?.stopLoss;
        const target = protector?.targetPrice;
        // Selling here would book a loss that did not happen: the share count changed, not the money.
        if (!contract && sl && looksLikeCorporateAction(ltp, sl)) {
          const reason = `Price ₹${ltp} is far below the stop ₹${sl}: possible split or bonus. Not sold automatically; check it and sell yourself`;
          result.errors.push({ symbol: pos.symbol, reason });
          this.warnOncePerDay(userId, pos.symbol, reason);
          continue;
        }

        if (expiring) {
          const order = await this.closePosition(userId, accountId, pos.symbol, `expiry-${Date.now()}`, 'EXPIRY_SQUARE_OFF');
          result.closed.push({ symbol: pos.symbol, reason: 'EXPIRY_SQUARE_OFF', exitPrice: order.fillPrice ?? ltp, pnl: exitPnl(pos.averagePrice, order, ltp) });
          continue;
        }

        if (protector && dueForDayEndExit(protector, new Date(), deskSquareOff)) {
          const order = await this.closePosition(userId, accountId, pos.symbol, `day-end-${Date.now()}`, 'DAY_END_EXIT');
          result.closed.push({ symbol: pos.symbol, reason: 'DAY_END_EXIT', exitPrice: order.fillPrice ?? ltp, pnl: exitPnl(pos.averagePrice, order, ltp) });
          continue;
        }

        if (intraday) {
          const part = intraday < pos.quantity ? intraday : undefined;
          const order = await this.closePosition(userId, accountId, pos.symbol, `square-off-${Date.now()}`, 'INTRADAY_SQUARE_OFF', part, { product: 'MIS' });
          result.closed.push({ symbol: pos.symbol, reason: 'INTRADAY_SQUARE_OFF', exitPrice: order.fillPrice ?? ltp, pnl: exitPnl(pos.averagePrice, order, ltp) });
          continue;
        }

        if (marginWatched && (await this.marginShort(userId, accountId, marginRate))) {
          const order = await this.closePosition(userId, accountId, pos.symbol, `margin-${Date.now()}`, 'MARGIN_SHORTFALL');
          result.closed.push({ symbol: pos.symbol, reason: 'MARGIN_SHORTFALL', exitPrice: order.fillPrice ?? ltp, pnl: exitPnl(pos.averagePrice, order, ltp) });
          continue;
        }

        if (ruleExit) {
          const order = await this.closePosition(userId, accountId, pos.symbol, `rule-${Date.now()}`, 'STRATEGY_EXIT');
          result.closed.push({ symbol: pos.symbol, reason: 'STRATEGY_EXIT', exitPrice: order.fillPrice ?? ltp, pnl: exitPnl(pos.averagePrice, order, ltp) });
          continue;
        }

        const hitTarget = Boolean(target && ltp >= target);
        if (hitTarget || (sl && ltp <= sl)) {
          const reason = hitTarget
            ? 'AI_TARGET_BOOKED'
            : (sl as number) >= pos.averagePrice
              ? 'AI_TRAILING_SL_HIT'
              : 'AI_STOP_LOSS_HIT';
          const order = await this.closePosition(userId, accountId, pos.symbol, `ai-exit-${Date.now()}`, reason);
          result.closed.push({ symbol: pos.symbol, reason, exitPrice: order.fillPrice ?? ltp, pnl: exitPnl(pos.averagePrice, order, ltp) });
          if (hitTarget && isDeskOrder(protector?.clientOrderId)) await this.moveDeskStopsToCost(userId, accountId, pos.symbol, result);
          continue;
        }

        const step = protector?.booking?.find((s) => !s.done);
        if (protector && step && ltp >= step.price) {
          await this.bookPart(userId, accountId, pos, protector, step, ltp, result);
          continue;
        }

        if (protector?.trailPct) {
          const followed = round2(ltp * (1 - protector.trailPct / 100));
          if (followed > (sl ?? 0)) {
            await this.orderModel.updateOne({ _id: protector._id }, { $set: { stopLoss: followed } });
            result.updatedStops.push({ symbol: pos.symbol, oldSl: sl ?? 0, newSl: followed, stage: 'FOLLOWING_PRICE' });
          }
          continue;
        }

        if (!protector?.trailingSl || !target) continue;
        const move = planTrailingStop({ averagePrice: pos.averagePrice, quantity: pos.quantity, stopLoss: sl, target: protector.trailTarget ?? target, ltp, rates: costRates(pos.symbol) });
        if (move) {
          await this.orderModel.updateOne({ _id: protector._id }, { $set: { stopLoss: move.stopLoss } });
          result.updatedStops.push({ symbol: pos.symbol, oldSl: sl ?? 0, newSl: move.stopLoss, stage: move.stage });
        }
      } catch (err) {
        result.errors.push({ symbol: pos.symbol, reason: (err as Error).message });
      }
    }

    return result;
  }

  /**
   * Whether free cash and the margin behind the futures, less their open loss, no longer cover the margin at
   * today's prices. False when any of them has no fresh price, since the loss is then unknown.
   */
  private async marginShort(userId: string, accountId: string, marginRate: number): Promise<boolean> {
    const account = await this.getOwnedAccount(userId, accountId);
    const futures = (await this.listPositions(userId, accountId)).filter((p) => p.quantity > 0 && parseContract(p.symbol)?.kind === 'FUTURE');
    let behind = account.cashBalance - (account.reservedCash ?? 0);
    let required = 0;
    for (const p of futures) {
      const quote = await this.quote(p.symbol);
      if (!quote || quote.price <= 0 || this.isStale(quote)) return false;
      behind += investedValue(p.symbol, p.quantity, p.averagePrice, p.marginRate) + (quote.price - p.averagePrice) * p.quantity;
      required += quote.price * p.quantity * marginRate;
    }
    return behind < required;
  }

  /**
   * Server-side stop/target watch for every account holding a protected position, so exits do not depend on
   * a browser tab staying open. Called by PaperExitMonitor; does nothing while the market is closed.
   */
  private async bookPart(
    userId: string,
    accountId: string,
    pos: PaperPositionDto,
    protector: PaperOrderDocument,
    step: NonNullable<PaperOrderDocument['booking']>[number],
    ltp: number,
    result: ExitEvaluation,
  ): Promise<void> {
    const quantity = Math.min(step.quantity, pos.quantity);
    // A step without a quantity only moves the stop.
    if (quantity > 0) {
      const order = await this.closePosition(userId, accountId, pos.symbol, `part-${Date.now()}`, 'AI_TARGET_BOOKED', quantity);
      result.closed.push({ symbol: pos.symbol, reason: 'AI_TARGET_BOOKED', exitPrice: order.fillPrice ?? ltp, pnl: exitPnl(pos.averagePrice, order, ltp) });
    }
    const stopLoss = Math.max(protector.stopLoss ?? 0, Math.min(step.stop, ltp));
    const booking = protector.booking!.map((s) => ({ price: s.price, quantity: s.quantity, stop: s.stop, done: s.done || s.price === step.price }));
    await this.orderModel.updateOne({ _id: protector._id }, { $set: { stopLoss, booking } });
    result.updatedStops.push({ symbol: pos.symbol, oldSl: protector.stopLoss ?? 0, newSl: stopLoss, stage: 'BREAKEVEN_LOCKED' });
  }

  async sweepProtectiveExits(): Promise<void> {
    if (!getNseMarketSession().open) return;
    const accountIds = await this.orderModel.distinct('accountId', {
      side: SetupDirection.BUY,
      status: 'FILLED',
      // Option and future holders are included even without a stop, so expiry is always settled.
      $or: [{ stopLoss: { $gt: 0 } }, { targetPrice: { $gt: 0 } }, { symbol: /-(CE|PE|FUT)$/ }, { product: 'MIS' }],
    });
    for (const id of accountIds) {
      const account = await this.accountModel.findById(id);
      if (!account) continue;
      await this.evaluateTrailingExits(account.userId.toString(), account._id.toString()).catch(() => undefined);
    }
  }

  /** Shared across accounts: the scan covers the whole universe and replaces every scanner setup. */
  private async refreshSetups(): Promise<number> {
    if (!this.setupsService) return 0;
    if (!this.lastScan || Date.now() - this.lastScan.at >= AUTO_SCAN_MIN_INTERVAL_MS) {
      const result = this.setupsService.scanLiveSetups().then(
        (r) => r.scanned,
        () => {
          this.lastScan = undefined;
          return 0;
        },
      );
      this.lastScan = { at: Date.now(), result };
    }
    return this.lastScan.result;
  }

  /** `verdict` is the 200-day gate for every bullish buy; `short` is the extra 50-day gate for stock setups. */
  private async checkMarketTrend(): Promise<{ verdict: ReturnType<typeof marketTrendGate>; short: ReturnType<typeof marketTrendGate> }> {
    const now = new Date();
    const day = istDayStart(now).getTime();
    if (this.trendGate?.day === day) return this.trendGate;
    // 400 calendar days hold comfortably more than 200 trading days.
    const from = new Date(now.getTime() - 400 * 86_400_000);
    const bars = await this.marketData.getCandles('NIFTY', '1d', from, now).catch(() => null);
    const verdict = marketTrendGate(bars, now);
    const short = marketTrendGate(bars, now, SHORT_TREND_SMA_DAYS);
    // A failed download is retried next cycle instead of pausing buys all day.
    if (verdict.allowed || !verdict.dataMissing) this.trendGate = { day, verdict, short };
    return { verdict, short };
  }

  /** One cycle for every portfolio that asked for server auto-trade. The setups are rescanned once. */
  async sweepAutoTrades(open = getNseMarketSession().open): Promise<void> {
    if (!open) return;
    const accounts = await this.accountModel.find({ autoTrade: true, deletedAt: null });
    for (const [index, account] of accounts.entries()) {
      await this.runAiAutoTradeCycle(account.userId.toString(), account._id.toString(), { refreshScan: index === 0, maxEntriesPerCycle: 2 }).catch(
        (err) => this.logger.warn(`auto-trade failed for account ${account._id}: ${(err as Error).message}`),
      );
    }
  }

  /**
   * Autonomous AI Paper Trading Cycle:
   * 1) Enforces NSE market hours (Mon-Fri 09:15-15:30 IST, non-holiday)
   * 2) Evaluates trailing SL & target booking on open positions
   * 3) Optionally rescans, then enters the best BUY stock setups that pass planEntry. Each setup is traded
   *    once (clientOrderId `auto-<setupId>`), and a symbol sold today is not bought again today.
   *    No new buys while NIFTY is below its 200-day average; exits are unaffected.
   */
  async runAiAutoTradeCycle(
    userId: string,
    accountId: string,
    options: { refreshScan?: boolean; maxEntriesPerCycle?: number } = {},
  ): Promise<AutoTradeCycleResult> {
    this.assertMarketOpen();
    await this.getOwnedAccount(userId, accountId);
    return this.singleFlight(this.runningCycles, accountId, async () => {
      const result = await this.runCycle(userId, accountId, options);
      for (const entry of result.entered) {
        this.alert(userId, 'Paper auto-trade entry', `${entry.symbol} qty ${entry.quantity} at ₹${entry.fillPrice}, SL ₹${entry.stopLoss}, ${entry.targetPrice ? `target ₹${entry.targetPrice}` : 'exit by strategy rule'}`, 'TRADES');
      }
      return result;
    });
  }

  private async runCycle(
    userId: string,
    accountId: string,
    options: { refreshScan?: boolean; maxEntriesPerCycle?: number },
  ): Promise<AutoTradeCycleResult> {
    const exitsRes = await this.evaluateTrailingExits(userId, accountId);
    const exits = { checked: exitsRes.checked, updatedStops: exitsRes.updatedStops.length, closed: exitsRes.closed.length };
    const scanned = options.refreshScan ? await this.refreshSetups() : 0;
    const entered: AutoTradeCycleResult['entered'] = [];
    const skipped: AutoTradeCycleResult['skipped'] = [];
    if (!this.setupsService) return { scanned, exits, entered, skipped };

    const instruments = (await this.getOwnedAccount(userId, accountId)).autoInstruments ?? ['STOCKS'];
    const maxEntries = Math.min(Math.max(0, Math.floor(options.maxEntriesPerCycle ?? 2)), MAX_AUTO_ENTRIES_PER_CYCLE);
    // The 200-day filter stops bullish buys (stocks, calls, futures). A put is a bearish trade and passes.
    const { verdict: trend, short: shortTrend } = await this.checkMarketTrend();
    if (!trend.allowed) skipped.push({ symbol: 'NIFTY', reason: trend.reason });

    if (instruments.includes('INDEX_OPTIONS') || instruments.includes('INDEX_FUTURES')) {
      await this.enterDerivatives(userId, accountId, instruments, trend.allowed, maxEntries, entered, skipped);
    }
    if (!trend.allowed || !instruments.includes('STOCKS')) return { scanned, exits, entered, skipped };

    const [riskSettings, positions, stockSetups, fills] = await Promise.all([
      this.risk.getSettings(userId),
      this.listPositions(userId, accountId),
      this.setupsService.list({ category: SetupCategory.STOCKS, direction: SetupDirection.BUY }, userId),
      this.orderModel.find({ accountId: new Types.ObjectId(accountId), status: 'FILLED' }).sort({ createdAt: 1 }),
    ]);

    let liveSetups = stockSetups.filter((s) => s.source === AUTO_TRADE_SETUP_SOURCE);
    if (liveSetups.length === 0) skipped.push({ symbol: 'STOCKS', reason: 'No live scanner setup right now' });
    // Only the scanner setups need the 50-day gate; strategy lab signals are tested with their own rules.
    if (liveSetups.length > 0 && !shortTrend.allowed) {
      skipped.push({ symbol: 'NIFTY', reason: shortTrend.reason });
      liveSetups = [];
    }
    const openPositions = positions.filter((p) => p.quantity > 0);
    const openSymbols = new Set(openPositions.map((p) => p.symbol.toUpperCase()));
    const invested = openPositions.reduce((total, p) => total + investedValue(p.symbol, p.quantity, p.averagePrice, p.marginRate), 0);
    const usedOrderIds = new Set(fills.map((o) => o.clientOrderId));
    const dayStart = istDayStart(new Date()).getTime();
    const soldToday = new Set(
      fills.filter((o) => o.side === SetupDirection.SELL && o.createdAt.getTime() >= dayStart).map((o) => o.symbol),
    );
    let availableSlots = Math.max(0, riskSettings.maxOpenPositions - openSymbols.size);
    const sorted = [...liveSetups].sort((a, b) => b.score - a.score);

    for (const setup of sorted) {
      if (entered.length >= maxEntries || availableSlots <= 0) break;
      const sym = setup.symbol.split(' ')[0].toUpperCase();
      const skip = (reason: string) => skipped.push({ symbol: sym, reason });
      if (openSymbols.has(sym)) {
        skip('Already holding open position');
        continue;
      }
      if (usedOrderIds.has(`auto-${setup.id}`)) {
        skip('This setup was already traded');
        continue;
      }
      if (soldToday.has(sym)) {
        skip('Already exited today');
        continue;
      }

      const priceWait = (await this.getOwnedAccount(userId, accountId)).priceWait ?? 'OFF';
      if (priceWait !== 'OFF') {
        const known = await this.waits?.findOne({ accountId: new Types.ObjectId(accountId), clientOrderId: `auto-${setup.id}` });
        if (known) {
          skip(known.status === 'WAITING' ? `Waiting for ₹${known.entry}` : 'Its wait has ended');
          continue;
        }
      }

      const now = new Date();
      const daily = await this.marketData.getCandles(sym, '1d', new Date(now.getTime() - 400 * 86_400_000), now).catch(() => null);
      const adx = trendStrength(daily, now);
      if (adx === null) {
        skip('No daily history to check the trend strength');
        continue;
      }
      if (adx < MIN_TREND_ADX) {
        skip(`Trend is weak (ADX ${adx}, needs ${MIN_TREND_ADX})`);
        continue;
      }

      const quote = await this.marketData.getQuote(sym).catch(() => null);
      if (!quote || quote.price <= 0 || this.isStale(quote)) {
        skip('No fresh quote');
        continue;
      }
      const ltp = round2(quote.price);
      // Re-read each time: the previous entry of this cycle has spent cash.
      const account = await this.getOwnedAccount(userId, accountId);
      const plan = planEntry({
        ltp,
        setup,
        equity: account.cashBalance + invested,
        availableCash: account.cashBalance - (account.reservedCash ?? 0),
        riskPercent: riskSettings.riskPerTradePercent || 1,
        sizing: account.autoSizing ?? 'BALANCE',
      });
      if (!plan.ok) {
        const entry = round2((setup.entryZone.min + setup.entryZone.max) / 2);
        const outside = ltp < setup.entryZone.min || ltp > setup.entryZone.max;
        const readyAtEntry =
          priceWait !== 'OFF' &&
          outside &&
          ltp > setup.stopLoss &&
          planEntry({
            ltp: entry,
            setup,
            equity: account.cashBalance + invested,
            availableCash: account.cashBalance - (account.reservedCash ?? 0),
            riskPercent: riskSettings.riskPerTradePercent || 1,
            sizing: account.autoSizing ?? 'BALANCE',
          }).ok;
        if (readyAtEntry && this.waits) {
          await this.waits.create({
            userId: account.userId,
            accountId: account._id,
            clientOrderId: `auto-${setup.id}`,
            symbol: sym,
            setup,
            entry,
            fromAbove: ltp > entry,
            adx,
          });
          skip(`Waiting for ₹${entry}`);
          continue;
        }
        skip(plan.reason);
        continue;
      }

      try {
        const order = await this.autoBuy(userId, {
          accountId,
          symbol: sym,
          side: SetupDirection.BUY,
          orderType: 'MARKET',
          quantity: plan.quantity,
          requestedPrice: ltp,
          clientOrderId: `auto-${setup.id}`,
          stopLoss: plan.stopLoss,
          targetPrice: plan.target,
          trailTarget: plan.trailTarget,
          trailingSl: true,
          entryReason: setupReason(setup, [
            `Price ₹${ltp} was inside the buy zone ₹${setup.entryZone.min} to ₹${setup.entryZone.max}`,
            `The trend was clear (ADX ${adx}, at least ${MIN_TREND_ADX}) and NIFTY was above its ${SHORT_TREND_SMA_DAYS}-day average`,
          ]),
        });
        openSymbols.add(sym);
        availableSlots -= 1;
        entered.push({
          symbol: sym,
          quantity: plan.quantity,
          fillPrice: order.fillPrice ?? ltp,
          stopLoss: plan.stopLoss,
          targetPrice: plan.target,
          score: setup.score,
        });
      } catch (err) {
        skip((err as Error).message);
      }
    }

    const signals = (await this.lab?.tradableSignals()) ?? [];
    for (const signal of signals) {
      if (entered.length >= maxEntries || availableSlots <= 0) break;
      const sym = signal.symbol.toUpperCase();
      const clientOrderId = `auto-lab-${signal.strategyId}-${sym}-${signal.barDate}`;
      const skip = (reason: string) => skipped.push({ symbol: sym, reason });
      if (openSymbols.has(sym) || usedOrderIds.has(clientOrderId) || soldToday.has(sym)) continue;

      const quote = await this.marketData.getQuote(sym).catch(() => null);
      if (!quote || quote.price <= 0 || this.isStale(quote)) {
        skip('No fresh quote');
        continue;
      }
      const ltp = round2(quote.price);
      const account = await this.getOwnedAccount(userId, accountId);
      const plan = planLabEntry({
        ltp,
        signal,
        equity: account.cashBalance + invested,
        availableCash: account.cashBalance - (account.reservedCash ?? 0),
        riskPercent: riskSettings.riskPerTradePercent || 1,
        sizing: account.autoSizing ?? 'BALANCE',
      });
      if (!plan.ok) {
        skip(plan.reason);
        continue;
      }
      try {
        const order = await this.autoBuy(userId, {
          accountId,
          symbol: sym,
          side: SetupDirection.BUY,
          orderType: 'MARKET',
          quantity: plan.quantity,
          requestedPrice: ltp,
          clientOrderId,
          stopLoss: plan.stopLoss,
          labStrategy: signal.strategyId,
          entryReason: labReason(signal.strategyId, ltp),
        });
        openSymbols.add(sym);
        availableSlots -= 1;
        entered.push({ symbol: sym, quantity: plan.quantity, fillPrice: order.fillPrice ?? ltp, stopLoss: plan.stopLoss, targetPrice: 0, score: 0 });
      } catch (err) {
        skip((err as Error).message);
      }
    }

    return { scanned, exits, entered, skipped: skipped.slice(0, 10) };
  }

  /**
   * Auto entries in NIFTY/BANKNIFTY from the index setups: a bullish setup buys the at-the-money call and/or the
   * future, a bearish one buys the put (there is no short selling). Appends to `entered` and `skipped`.
   */
  private async enterDerivatives(
    userId: string,
    accountId: string,
    instruments: PaperInstrument[],
    bullishAllowed: boolean,
    maxEntries: number,
    entered: AutoTradeCycleResult['entered'],
    skipped: AutoTradeCycleResult['skipped'],
  ): Promise<void> {
    const [riskSettings, setups] = await Promise.all([
      this.risk.getSettings(userId),
      this.setupsService!.list({ category: SetupCategory.INDEX_OPTIONS }, userId),
    ]);
    const now = new Date();
    const liveSetups = setups.filter((s) => s.source === AUTO_TRADE_SETUP_SOURCE);
    if (liveSetups.length === 0) skipped.push({ symbol: 'INDEX', reason: 'No live NIFTY/BANKNIFTY setup right now' });

    for (const setup of [...liveSetups].sort((a, b) => b.score - a.score)) {
      const name = setup.symbol.split(' ')[0].toUpperCase() as Underlying;
      if (!INDEX_CONTRACTS[name]) continue;
      const bullish = setup.direction === SetupDirection.BUY;
      if (bullish && !bullishAllowed) continue;

      for (const kind of ['OPTION', 'FUTURE'] as const) {
        if (entered.length >= maxEntries) return;
        if (!instruments.includes(kind === 'OPTION' ? 'INDEX_OPTIONS' : 'INDEX_FUTURES')) continue;
        if (kind === 'FUTURE' && !bullish) continue;
        const label = `${name} ${kind}`;
        const skip = (reason: string) => skipped.push({ symbol: label, reason });

        // Re-read each time: the previous entry has spent cash.
        const account = await this.getOwnedAccount(userId, accountId);
        const positions = (await this.listPositions(userId, accountId)).filter((p) => p.quantity > 0);
        const orders = await this.orderModel.find({ accountId: account._id, status: 'FILLED' }).sort({ createdAt: 1 });
        const sameContract = (s: string) => {
          const c = parseContract(s);
          return c !== null && c.underlying === name && c.kind === kind;
        };
        const clientOrderId = `auto-${kind}-${setup.id}`;
        if (positions.some((p) => sameContract(p.symbol))) {
          skip('Already holding open position');
          continue;
        }
        if (orders.some((o) => o.clientOrderId === clientOrderId)) {
          skip('This setup was already traded');
          continue;
        }
        const today = istDateOf(now);
        if (orders.some((o) => o.side === SetupDirection.SELL && sameContract(o.symbol) && istDateOf(o.createdAt) === today)) {
          skip('Already exited today');
          continue;
        }

        const spot = await this.marketData.getQuote(name).catch(() => null);
        if (!spot || this.isStale(spot)) {
          skip('No fresh quote');
          continue;
        }
        const inZone = spot.price >= setup.entryZone.min * 0.995 && spot.price <= setup.entryZone.max * 1.005;
        if (!inZone || (bullish ? spot.price <= setup.stopLoss : spot.price >= setup.stopLoss)) {
          skip(`Index ${round2(spot.price)} is outside the setup's entry zone`);
          continue;
        }

        // Nearest expiry that is not today or tomorrow, so time decay does not take the whole premium at once.
        const expiry = expiryDates(name, kind, now, 4).find(
          (e) => Date.parse(e) - Date.parse(today) >= 2 * 86_400_000,
        );
        if (!expiry) continue;
        const step = INDEX_CONTRACTS[name].strikeStep;
        const symbol = contractSymbol(
          kind === 'FUTURE'
            ? { kind, underlying: name, expiry }
            : { kind, underlying: name, expiry, strike: Math.round(spot.price / step) * step, optionType: bullish ? 'CE' : 'PE' },
        );
        const quote = await this.quote(symbol);
        if (!quote) {
          skip('No fresh quote');
          continue;
        }
        // Options exit on their own premium; a future uses the index stop and target shifted by its premium to spot.
        const basis = quote.price - spot.price;
        const plan = planDerivative({
          symbol,
          price: quote.price,
          stopLoss: kind === 'OPTION' ? quote.price * (1 - OPTION_STOP) : setup.stopLoss + basis,
          target: kind === 'OPTION' ? quote.price * (1 + OPTION_TARGET) : (setup.targets[0] ?? 0) + basis,
          equity: account.cashBalance + positions.reduce((t, p) => t + investedValue(p.symbol, p.quantity, p.averagePrice, p.marginRate), 0),
          availableCash: account.cashBalance - (account.reservedCash ?? 0),
          riskPercent: riskSettings.riskPerTradePercent || 1,
          sizing: account.autoSizing ?? 'BALANCE',
          marginRate: (await this.userCosts(userId)).marginRate,
        });
        if (!plan.ok) {
          skip(plan.reason);
          continue;
        }

        try {
          const order = await this.autoBuy(userId, {
            accountId,
            symbol,
            side: SetupDirection.BUY,
            orderType: 'MARKET',
            quantity: plan.quantity,
            requestedPrice: quote.price,
            clientOrderId,
            stopLoss: plan.stopLoss,
            targetPrice: plan.target,
            trailingSl: true,
            entryReason: {
              ...setupReason(setup, [
                `${name} was ${round2(spot.price)}, inside the setup zone ${setup.entryZone.min} to ${setup.entryZone.max}`,
                kind === 'FUTURE'
                  ? 'Bullish signal, so it bought the future. Stop and target follow the index levels'
                  : `${bullish ? 'Bullish signal, so it bought a Call' : 'Bearish signal, so it bought a Put'}. Stop is ${OPTION_STOP * 100}% below the premium paid, target ${OPTION_TARGET * 100}% above it`,
              ]),
              underlying: name,
              underlyingPrice: round2(spot.price),
            },
          });
          entered.push({
            symbol,
            quantity: plan.quantity,
            fillPrice: order.fillPrice ?? quote.price,
            stopLoss: plan.stopLoss,
            targetPrice: plan.target,
            score: setup.score,
          });
        } catch (err) {
          skip((err as Error).message);
        }
      }
    }
  }

  /** Filled orders of one owned account as CSV (P11). Paper-only; every row is labelled SIMULATED. */
  async exportTradesCsv(userId: string, accountId: string): Promise<string> {
    await this.getOwnedAccount(userId, accountId);
    const orders = await this.orderModel
      .find({ accountId: new Types.ObjectId(accountId), status: 'FILLED' })
      .sort({ createdAt: 1 });
    const rows: TradeCsvRow[] = orders.map((order) => ({
      symbol: order.symbol,
      side: order.side,
      quantity: order.quantity,
      price: order.fillPrice ?? order.requestedPrice,
      fees: order.charges,
      filledAt: ((order as unknown as { updatedAt?: Date }).updatedAt ?? order.createdAt).toISOString(),
    }));
    return toTradesCsv(rows);
  }

  async getPerformance(userId: string, accountId: string) {
    const account = await this.getOwnedAccount(userId, accountId);
    const orders = await this.orderModel
      .find({ accountId: new Types.ObjectId(accountId), status: 'FILLED' })
      .sort({ createdAt: 1 });
    // Auto orders carry the setup id at the end of their clientOrderId: auto-<id> or auto-<kind>-<id>.
    const setupIdOf = (clientOrderId?: string) =>
      clientOrderId?.startsWith('auto-') ? clientOrderId.split('-').pop() : undefined;
    const ids = orders.map((o) => setupIdOf(o.clientOrderId)).filter((id): id is string => Boolean(id && Types.ObjectId.isValid(id)));
    const setups = ids.length && this.setupModel ? await this.setupModel.find({ _id: { $in: ids } }, { strategyType: 1 }) : [];
    const strategies = new Map(setups.map((s) => [String(s._id), s.strategyType]));
    // A waiting limit order trades later than it was placed, so fills are ordered by when they traded.
    const tradedAt = (o: PaperOrderDocument) => o.filledAt ?? (o as unknown as { createdAt: Date }).createdAt;
    return summarisePerformance(
      [...orders].sort((a, b) => tradedAt(a).getTime() - tradedAt(b).getTime()).map((o) => ({
        symbol: o.symbol,
        side: o.side === SetupDirection.BUY ? 'BUY' : 'SELL',
        quantity: o.quantity,
        price: o.fillPrice ?? o.requestedPrice,
        charges: o.charges,
        filledAt: tradedAt(o).toISOString(),
        exitReason: o.exitReason,
        stopLoss: o.stopLoss,
        initialStop: o.initialStop,
        marginRate: o.marginRate,
        targetPrice: o.targetPrice,
        origin: o.clientOrderId?.startsWith('auto-') ? 'AUTO' : 'MANUAL',
        strategy:
          deskOf(o.clientOrderId) ??
          LAB_STRATEGIES.find((s) => s.id === o.labStrategy)?.name ??
          strategies.get(setupIdOf(o.clientOrderId) ?? ''),
      })),
      account.initialBalance,
    );
  }

  async listFills(userId: string, accountId: string) {
    await this.getOwnedAccount(userId, accountId);
    const docs = await this.ledgerModel
      .find({ accountId: new Types.ObjectId(accountId) })
      .sort({ createdAt: -1 })
      .limit(100);

    return docs.map((entry) => ({
      id: entry._id.toString(),
      accountId: entry.accountId.toString(),
      orderId: entry.orderId.toString(),
      cashDelta: entry.cashDelta,
      charges: entry.charges,
      description: entry.description,
      createdAt: (entry as unknown as { createdAt: Date }).createdAt?.toISOString() ?? new Date().toISOString(),
    }));
  }

  async listPositions(userId: string, accountId: string): Promise<PaperPositionDto[]> {
    await this.getOwnedAccount(userId, accountId);
    return this.computePositions(new Types.ObjectId(accountId));
  }

  private async computePositions(accountId: Types.ObjectId, session?: ClientSession): Promise<PaperPositionDto[]> {
    const orders = await this.orderModel
      .find({ accountId, status: 'FILLED' }, null, { session })
      .sort({ createdAt: 1 });
    // A limit order trades when it fills, which can be after orders placed later than it.
    const tradedAt = (o: PaperOrderDocument) => (o.filledAt ?? (o as unknown as { createdAt?: Date }).createdAt)?.getTime() ?? 0;
    orders.sort((a, b) => tradedAt(a) - tradedAt(b));

    const map = new Map<string, { qty: number; totalCost: number; margin: number; realizedPnl: number; product?: 'NRML' | 'MIS' }>();
    for (const o of orders) {
      const pos = map.get(o.symbol) ?? { qty: 0, totalCost: 0, margin: 0, realizedPnl: 0 };
      const price = o.fillPrice ?? o.requestedPrice;
      if (o.side === SetupDirection.BUY) {
        // Buys of one symbol merge into one position; the latest buy names its product.
        pos.product = o.product ?? pos.product;
        pos.qty += o.quantity;
        pos.totalCost = round2(pos.totalCost + price * o.quantity);
        pos.margin += price * o.quantity * (o.marginRate ?? FUTURE_MARGIN_RATE);
      } else {
        const avg = pos.qty > 0 ? pos.totalCost / pos.qty : price;
        pos.realizedPnl = round2(pos.realizedPnl + (price - avg) * o.quantity);
        // A sale takes margin off at the position's average rate.
        const rate = pos.totalCost > 0 ? pos.margin / pos.totalCost : 0;
        pos.qty -= o.quantity;
        pos.totalCost = round2(Math.max(0, pos.qty * avg));
        pos.margin = pos.totalCost * rate;
      }
      map.set(o.symbol, pos);
    }

    return Array.from(map.entries())
      .filter(([, p]) => p.qty !== 0 || p.realizedPnl !== 0)
      .map(([symbol, p]) => ({
        symbol,
        quantity: p.qty,
        averagePrice: p.qty !== 0 ? round2(p.totalCost / Math.abs(p.qty)) : 0,
        realizedPnl: p.realizedPnl,
        product: p.product,
        ...(parseContract(symbol)?.kind === 'FUTURE' && p.totalCost > 0 ? { marginRate: p.margin / p.totalCost } : {}),
      }));
  }
}
