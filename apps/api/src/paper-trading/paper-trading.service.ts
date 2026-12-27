import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ClientSession, Model, Types } from 'mongoose';
import { DataFreshness, PaperAccountDto, PaperOrderDto, PaperPositionDto, SetupCategory, SetupDirection } from '@atp/types';
import { RealtimeService } from '../realtime/realtime.service';
import { SetupsService } from '../setups/setups.service';
import { availableQuantity, reconcileAccount } from './paper-fill';
import { MARKET_DATA_PROVIDER, MarketDataProvider } from '../market-data/market-data.provider';
import { classifyQuoteAge } from '../market-data/quote-freshness';
import { getNseMarketSession, NseMarketSessionStatus } from '../market-data/nse-market-hours';
import { RiskService } from '../risk/risk.service';
import { istDayStart, realisedLossToday } from './daily-risk';
import { marketTrendGate, planEntry, planTrailingStop, protectiveOrder } from './auto-trade-rules';
import { PaperAccount, PaperAccountDocument } from '../database/schemas/paper-account.schema';
import { PaperOrder, PaperOrderDocument } from '../database/schemas/paper-order.schema';
import { PaperLedgerEntry, PaperLedgerEntryDocument } from '../database/schemas/paper-ledger-entry.schema';
import { toTradesCsv, TradeCsvRow } from './paper-csv';

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

/** Signals use closed daily bars, so a rescan more often than this cannot change much. */
const AUTO_SCAN_MIN_INTERVAL_MS = 15 * 60_000;
const MAX_AUTO_ENTRIES_PER_CYCLE = 5;

export interface ExitEvaluation {
  checked: number;
  updatedStops: Array<{ symbol: string; oldSl: number; newSl: number; stage: string }>;
  closed: Array<{ symbol: string; reason: string; exitPrice: number }>;
  errors: Array<{ symbol: string; reason: string }>;
}

export interface AutoTradeCycleResult {
  scanned: number;
  exits: { checked: number; updatedStops: number; closed: number };
  entered: Array<{ symbol: string; quantity: number; fillPrice: number; stopLoss: number; targetPrice: number; score: number }>;
  skipped: Array<{ symbol: string; reason: string }>;
}

@Injectable()
export class PaperTradingService {
  constructor(
    @InjectModel(PaperAccount.name) private readonly accountModel: Model<PaperAccountDocument>,
    @InjectModel(PaperOrder.name) private readonly orderModel: Model<PaperOrderDocument>,
    @InjectModel(PaperLedgerEntry.name) private readonly ledgerModel: Model<PaperLedgerEntryDocument>,
    @Inject(MARKET_DATA_PROVIDER) private readonly marketData: MarketDataProvider,
    private readonly risk: RiskService,
    @Optional() private readonly realtime?: RealtimeService,
    @Optional() private readonly setupsService?: SetupsService,
  ) {}

  private readonly maxQuoteAgeSeconds = Number(process.env.PAPER_MAX_QUOTE_AGE_SECONDS ?? 60);
  /** Free exchange feeds lag by a few minutes; anything older than this is not a tradable price. */
  private readonly maxDelayedQuoteAgeSeconds = Number(process.env.PAPER_MAX_DELAYED_QUOTE_AGE_SECONDS ?? 20 * 60);
  /** One exit check or auto cycle per account at a time; a second caller gets the running result. */
  private readonly runningExits = new Map<string, Promise<ExitEvaluation>>();
  private readonly runningCycles = new Map<string, Promise<AutoTradeCycleResult>>();
  private lastScan?: { at: number; result: Promise<number> };
  /** NIFTY trend verdict for one IST day; it only depends on completed daily bars. */
  private trendGate?: { day: number; verdict: ReturnType<typeof marketTrendGate> };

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

  /** MARKET orders need a fresh quote from the server. */
  private async assertFreshQuote(symbol: string): Promise<{ price: number; source: string }> {
    const quote = await this.marketData.getQuote(symbol.toUpperCase().trim());
    if (!quote || this.isStale(quote)) {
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
      quantity: doc.quantity,
      requestedPrice: doc.requestedPrice,
      fillPrice: doc.fillPrice,
      slippage: doc.slippage,
      charges: doc.charges,
      stopLoss: doc.stopLoss,
      targetPrice: doc.targetPrice,
      trailTarget: doc.trailTarget,
      trailingSl: doc.trailingSl,
      exitReason: doc.exitReason,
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
    if (!doc) {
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
    },
  ): PaperOrderDto {
    const matches =
      existing.accountId.toString() === payload.accountId &&
      existing.symbol === payload.symbol.toUpperCase().trim() &&
      existing.side === payload.side &&
      existing.orderType === payload.orderType &&
      existing.quantity === payload.quantity &&
      existing.requestedPrice === payload.requestedPrice;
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

  async createAccount(userId: string, name: string, initialBalance: number): Promise<PaperAccountDto> {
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

  async listAccounts(userId: string): Promise<PaperAccountDto[]> {
    const docs = await this.accountModel
      .find({ userId: new Types.ObjectId(userId) })
      .sort({ createdAt: -1 });
    return docs.map((doc) => this.toAccountDto(doc));
  }

  async getAccount(userId: string, id: string): Promise<PaperAccountDto> {
    return this.toAccountDto(await this.getOwnedAccount(userId, id));
  }

  computeOrderFill(side: SetupDirection, requestedPrice: number, quantity: number) {
    const slippage = round2(requestedPrice * 0.0005); // 5 bps simulated slippage
    const fillPrice = side === SetupDirection.BUY ? round2(requestedPrice + slippage) : round2(requestedPrice - slippage);
    const turnover = round2(fillPrice * quantity);
    const charges = round2(20 + turnover * 0.0003); // flat Rs 20 + 0.03% simulated STT/exchange/GST
    const cashDelta = side === SetupDirection.BUY ? round2(-(turnover + charges)) : round2(turnover - charges);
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
      feedFreshness?: DataFreshness;
      stopLoss?: number;
      targetPrice?: number;
      /** Price the trailing steps are measured against; defaults to targetPrice. */
      trailTarget?: number;
      trailingSl?: boolean;
      exitReason?: string;
    },
  ): Promise<PaperOrderDto> {
    this.assertMarketOpen();
    // The client's feedFreshness is ignored (D4); only the server's quote check counts.
    let executionRefPrice = payload.requestedPrice;
    if (payload.orderType === 'MARKET') {
      const liveQuote = await this.assertFreshQuote(payload.symbol);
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

    const normalizedSymbol = payload.symbol.toUpperCase().trim();
    const { slippage, fillPrice, charges, cashDelta } = this.computeOrderFill(
      payload.side,
      executionRefPrice,
      payload.quantity,
    );

    const availableCash = round2(account.cashBalance - (account.reservedCash ?? 0));
    if (payload.side === SetupDirection.BUY && availableCash + cashDelta < 0) {
      throw new BadRequestException({
        code: 'INSUFFICIENT_VIRTUAL_CASH',
        message: 'Insufficient available virtual cash balance for simulated order',
      });
    }

    if (payload.side === SetupDirection.SELL) {
      const positions = await this.listPositions(userId, account._id.toString());
      const held = positions.find((p) => p.symbol === normalizedSymbol)?.quantity ?? 0;
      const available = availableQuantity(held, await this.pendingSellQuantity(account._id, normalizedSymbol));
      if (available < payload.quantity) {
        throw new BadRequestException({
          code: 'INSUFFICIENT_HOLDINGS',
          message: `Cannot sell ${payload.quantity} ${normalizedSymbol}; only ${available} available`,
        });
      }
    }

    return this.placeOrder(userId, account, payload, normalizedSymbol, { fillPrice, slippage, charges, cashDelta });
  }

  /**
   * MARKET and LIMIT orders share one transaction: re-read the account, check cash or holdings against that read,
   * write the order, and bump the account version. The version bump makes concurrent orders on one account
   * serialise, so two LIMIT orders can no longer both reserve the same cash.
   */
  private async placeOrder(
    userId: string,
    account: PaperAccountDocument,
    payload: Parameters<PaperTradingService['submitOrder']>[1],
    normalizedSymbol: string,
    fill: { fillPrice: number; slippage: number; charges: number; cashDelta: number },
  ): Promise<PaperOrderDto> {
    const isMarket = payload.orderType === 'MARKET';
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
        if (payload.side === SetupDirection.SELL) {
          const positions = await this.computePositions(account._id, session);
          const held = positions.find((p) => p.symbol === normalizedSymbol)?.quantity ?? 0;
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
              quantity: payload.quantity,
              requestedPrice: payload.requestedPrice,
              clientOrderId: payload.clientOrderId,
              ...(isMarket ? { fillPrice: fill.fillPrice } : {}),
              slippage: fill.slippage,
              charges: fill.charges,
              stopLoss: payload.stopLoss,
              targetPrice: payload.targetPrice,
              trailTarget: payload.trailTarget,
              trailingSl: Boolean(payload.trailingSl),
              exitReason: payload.exitReason,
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
                cashDelta: fill.cashDelta,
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
            cashBalance: round2(fresh.cashBalance + fill.cashDelta),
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
  private async cancelPendingOrder(orderId: Types.ObjectId): Promise<PaperOrderDocument | null> {
    const session = await this.accountModel.db.startSession();
    let released: PaperOrderDocument | null = null;
    try {
      await session.withTransaction(async () => {
        released = (await this.orderModel.findOneAndUpdate(
          { _id: orderId, status: 'PENDING' },
          { $set: { status: 'CANCELLED' } },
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
    return docs.map((d) => this.toOrderDto(d));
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
  ): Promise<PaperOrderDto> {
    const normalizedSymbol = symbol.toUpperCase().trim();
    const positions = await this.listPositions(userId, accountId);
    const held = positions.find((p) => p.symbol === normalizedSymbol)?.quantity ?? 0;
    if (held <= 0) {
      throw new NotFoundException({ code: 'POSITION_NOT_FOUND', message: 'No open position for this symbol' });
    }
    // assertFreshQuote inside submitOrder throws STALE_FEED for a missing quote, so the ?? 0 is never used.
    const quote = await this.marketData.getQuote(normalizedSymbol);
    return this.submitOrder(userId, {
      accountId,
      symbol: normalizedSymbol,
      side: SetupDirection.SELL,
      orderType: 'MARKET',
      quantity: held,
      requestedPrice: quote?.price ?? 0,
      clientOrderId: `close-${normalizedSymbol}-${idempotencyKey}`,
      exitReason,
    });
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
    return this.singleFlight(this.runningExits, accountId, () => this.runExitEvaluation(userId, accountId));
  }

  private async runExitEvaluation(userId: string, accountId: string): Promise<ExitEvaluation> {
    const open = (await this.listPositions(userId, accountId)).filter((p) => p.quantity > 0);
    const result: ExitEvaluation = { checked: open.length, updatedStops: [], closed: [], errors: [] };

    for (const pos of open) {
      // One failing symbol (stale feed, rejected order) must not leave the others unprotected.
      try {
        const orders = await this.orderModel
          .find({ accountId: new Types.ObjectId(accountId), symbol: pos.symbol, status: 'FILLED' })
          .sort({ createdAt: 1 });
        const protector = protectiveOrder(orders);
        if (!protector) continue;

        const quote = await this.marketData.getQuote(pos.symbol);
        if (!quote || quote.price <= 0 || this.isStale(quote)) {
          result.errors.push({ symbol: pos.symbol, reason: 'No fresh quote' });
          continue;
        }
        const ltp = round2(quote.price);
        const sl = protector.stopLoss;
        const target = protector.targetPrice;

        const hitTarget = Boolean(target && ltp >= target);
        if (hitTarget || (sl && ltp <= sl)) {
          const reason = hitTarget
            ? 'AI_TARGET_BOOKED'
            : (sl as number) >= pos.averagePrice
              ? 'AI_TRAILING_SL_HIT'
              : 'AI_STOP_LOSS_HIT';
          const order = await this.closePosition(userId, accountId, pos.symbol, `ai-exit-${Date.now()}`, reason);
          result.closed.push({ symbol: pos.symbol, reason, exitPrice: order.fillPrice ?? ltp });
          continue;
        }

        if (!protector.trailingSl || !target) continue;
        const move = planTrailingStop({ averagePrice: pos.averagePrice, quantity: pos.quantity, stopLoss: sl, target: protector.trailTarget ?? target, ltp });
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
   * Server-side stop/target watch for every account holding a protected position, so exits do not depend on
   * a browser tab staying open. Called by PaperExitMonitor; does nothing while the market is closed.
   */
  async sweepProtectiveExits(): Promise<void> {
    if (!getNseMarketSession().open) return;
    const accountIds = await this.orderModel.distinct('accountId', {
      side: SetupDirection.BUY,
      status: 'FILLED',
      $or: [{ stopLoss: { $gt: 0 } }, { targetPrice: { $gt: 0 } }],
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

  private async checkMarketTrend(): Promise<ReturnType<typeof marketTrendGate>> {
    const now = new Date();
    const day = istDayStart(now).getTime();
    if (this.trendGate?.day === day) return this.trendGate.verdict;
    // 400 calendar days hold comfortably more than 200 trading days.
    const from = new Date(now.getTime() - 400 * 86_400_000);
    const bars = await this.marketData.getCandles('NIFTY', '1d', from, now).catch(() => null);
    const verdict = marketTrendGate(bars, now);
    // A failed download is retried next cycle instead of pausing buys all day.
    if (verdict.allowed || !verdict.dataMissing) this.trendGate = { day, verdict };
    return verdict;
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
    return this.singleFlight(this.runningCycles, accountId, () => this.runCycle(userId, accountId, options));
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

    const trend = await this.checkMarketTrend();
    if (!trend.allowed) {
      skipped.push({ symbol: 'NIFTY', reason: trend.reason });
      return { scanned, exits, entered, skipped };
    }

    const [riskSettings, positions, stockSetups, fills] = await Promise.all([
      this.risk.getSettings(userId),
      this.listPositions(userId, accountId),
      this.setupsService.list({ category: SetupCategory.STOCKS, direction: SetupDirection.BUY }, userId),
      this.orderModel.find({ accountId: new Types.ObjectId(accountId), status: 'FILLED' }).sort({ createdAt: 1 }),
    ]);

    const openPositions = positions.filter((p) => p.quantity > 0);
    const openSymbols = new Set(openPositions.map((p) => p.symbol.toUpperCase()));
    const invested = openPositions.reduce((total, p) => total + p.quantity * p.averagePrice, 0);
    const usedOrderIds = new Set(fills.map((o) => o.clientOrderId));
    const dayStart = istDayStart(new Date()).getTime();
    const soldToday = new Set(
      fills.filter((o) => o.side === SetupDirection.SELL && o.createdAt.getTime() >= dayStart).map((o) => o.symbol),
    );
    let availableSlots = Math.max(0, riskSettings.maxOpenPositions - openSymbols.size);
    const maxEntries = Math.min(Math.max(0, Math.floor(options.maxEntriesPerCycle ?? 2)), MAX_AUTO_ENTRIES_PER_CYCLE);
    const sorted = [...stockSetups].sort((a, b) => b.score - a.score);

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
      });
      if (!plan.ok) {
        skip(plan.reason);
        continue;
      }

      try {
        const order = await this.submitOrder(userId, {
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

    return { scanned, exits, entered, skipped: skipped.slice(0, 10) };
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

    const map = new Map<string, { qty: number; totalCost: number; realizedPnl: number }>();
    for (const o of orders) {
      const pos = map.get(o.symbol) ?? { qty: 0, totalCost: 0, realizedPnl: 0 };
      const price = o.fillPrice ?? o.requestedPrice;
      if (o.side === SetupDirection.BUY) {
        pos.qty += o.quantity;
        pos.totalCost = round2(pos.totalCost + price * o.quantity);
      } else {
        const avg = pos.qty > 0 ? pos.totalCost / pos.qty : price;
        pos.realizedPnl = round2(pos.realizedPnl + (price - avg) * o.quantity);
        pos.qty -= o.quantity;
        pos.totalCost = round2(Math.max(0, pos.qty * avg));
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
      }));
  }
}
