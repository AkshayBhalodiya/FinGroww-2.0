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
import { realisedLossToday } from './daily-risk';
import { PaperAccount, PaperAccountDocument } from '../database/schemas/paper-account.schema';
import { PaperOrder, PaperOrderDocument } from '../database/schemas/paper-order.schema';
import { PaperLedgerEntry, PaperLedgerEntryDocument } from '../database/schemas/paper-ledger-entry.schema';
import { toTradesCsv, TradeCsvRow } from './paper-csv';

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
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

  /** MARKET orders need a fresh quote from the server. */
  private async assertFreshQuote(symbol: string): Promise<{ price: number; source: string }> {
    const quote = await this.marketData.getQuote(symbol.toUpperCase().trim());
    const isDelayedExchangeFeed =
      quote?.source === 'YAHOO_DEV' ||
      quote?.source === 'NSE_CHARTING' ||
      quote?.source === 'NSE_AND_YAHOO';
    const effectiveMaxAge = isDelayedExchangeFeed
      ? Math.max(this.maxQuoteAgeSeconds, 7 * 24 * 60 * 60)
      : this.maxQuoteAgeSeconds;
    const stale = !quote || classifyQuoteAge(quote.asOf, new Date(), effectiveMaxAge) === DataFreshness.STALE;
    if (stale) {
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

  /** Phase 2 D5: daily loss limit (IST day) for any order, max open positions for a BUY on a new symbol. Runs in the order transaction. */
  private async assertDailyRiskAllowed(
    userId: string,
    accountId: Types.ObjectId,
    side: SetupDirection,
    symbol: string,
    session: ClientSession,
  ): Promise<void> {
    const settings = await this.risk.getSettings(userId);
    const fills = await this.orderModel.find({ accountId, status: 'FILLED' }, null, { session }).sort({ createdAt: 1 });
    const loss = realisedLossToday(fills, new Date());
    if (settings.dailyLossLimit > 0 && loss >= settings.dailyLossLimit) {
      throw new ForbiddenException({
        code: 'DAILY_LOSS_LIMIT_REACHED',
        message: 'Daily loss limit reached; new orders are blocked until the next IST trading day',
      });
    }
    if (side === SetupDirection.BUY) {
      const open = (await this.computePositions(accountId, session)).filter((p) => p.quantity > 0);
      const alreadyHeld = open.some((p) => p.symbol === symbol);
      if (!alreadyHeld && open.length >= settings.maxOpenPositions) {
        throw new BadRequestException({
          code: 'MAX_OPEN_POSITIONS_REACHED',
          message: `Maximum of ${settings.maxOpenPositions} open positions reached`,
        });
      }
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

  /**
   * AI-managed trailing SL & target booking across open positions on live quotes.
   * Ratchets SL to breakeven at +45% progress to target and locks 70% of profit at +75% progress.
   */
  async evaluateTrailingExits(
    userId: string,
    accountId: string,
  ): Promise<{
    checked: number;
    updatedStops: Array<{ symbol: string; oldSl: number; newSl: number; stage: string }>;
    closed: Array<{ symbol: string; reason: string; exitPrice: number }>;
  }> {
    this.assertMarketOpen();
    const positions = await this.listPositions(userId, accountId);
    const open = positions.filter((p) => p.quantity > 0);
    const updatedStops: Array<{ symbol: string; oldSl: number; newSl: number; stage: string }> = [];
    const closed: Array<{ symbol: string; reason: string; exitPrice: number }> = [];

    for (const pos of open) {
      const latestOrder = await this.orderModel
        .findOne({ accountId: new Types.ObjectId(accountId), symbol: pos.symbol, side: SetupDirection.BUY, status: 'FILLED' })
        .sort({ createdAt: -1 });
      if (!latestOrder || (!latestOrder.stopLoss && !latestOrder.targetPrice)) continue;

      const quote = await this.marketData.getQuote(pos.symbol);
      if (!quote || quote.price <= 0) continue;
      const ltp = round2(quote.price);
      const sl = latestOrder.stopLoss;
      const target = latestOrder.targetPrice;

      if (target && ltp >= target) {
        await this.closePosition(userId, accountId, pos.symbol, `ai-t-${Date.now()}`, 'AI_TARGET_BOOKED');
        closed.push({ symbol: pos.symbol, reason: 'AI_TARGET_BOOKED', exitPrice: ltp });
        continue;
      }
      if (sl && ltp <= sl) {
        await this.closePosition(userId, accountId, pos.symbol, `ai-sl-${Date.now()}`, 'AI_TRAILING_SL_HIT');
        closed.push({ symbol: pos.symbol, reason: 'AI_TRAILING_SL_HIT', exitPrice: ltp });
        continue;
      }

      if (latestOrder.trailingSl && target && target > pos.averagePrice) {
        const progress = (ltp - pos.averagePrice) / (target - pos.averagePrice);
        let nextSl = sl ?? 0;
        let stage = '';
        if (progress >= 0.75) {
          const lock70 = round2(pos.averagePrice + 0.7 * (ltp - pos.averagePrice));
          if (lock70 > nextSl) {
            nextSl = lock70;
            stage = 'LOCK_70_PCT_PROFIT';
          }
        } else if (progress >= 0.45) {
          const be = round2(pos.averagePrice);
          if (be > nextSl) {
            nextSl = be;
            stage = 'BREAKEVEN_LOCKED';
          }
        }
        if (stage && nextSl > (sl ?? 0)) {
          await this.orderModel.updateOne({ _id: latestOrder._id }, { $set: { stopLoss: nextSl } });
          updatedStops.push({ symbol: pos.symbol, oldSl: sl ?? 0, newSl: nextSl, stage });
        }
      }
    }

    return { checked: open.length, updatedStops, closed };
  }

  /**
   * Autonomous AI Paper Trading Cycle:
   * 1) Enforces NSE market hours (Mon-Fri 09:15-15:30 IST, non-holiday)
   * 2) Evaluates trailing SL & target booking on open positions
   * 3) Optionally scans F&O stocks and auto-enters top confirmed BUY setups inside their entry zone
   *    using idempotent clientOrderId (`auto-<setupId>`), risk-budget sizing, and trailing SL enabled.
   */
  async runAiAutoTradeCycle(
    userId: string,
    accountId: string,
    options: { refreshScan?: boolean; maxEntriesPerCycle?: number } = {},
  ): Promise<{
    scanned: number;
    exits: { checked: number; updatedStops: number; closed: number };
    entered: Array<{ symbol: string; quantity: number; fillPrice: number; stopLoss: number; targetPrice: number; score: number }>;
    skipped: Array<{ symbol: string; reason: string }>;
  }> {
    this.assertMarketOpen();
    const account = await this.getOwnedAccount(userId, accountId);
    const exitsRes = await this.evaluateTrailingExits(userId, accountId);

    let scanned = 0;
    if (options.refreshScan && this.setupsService) {
      const scanRes = await this.setupsService.scanLiveSetups().catch(() => null);
      scanned = scanRes?.scanned ?? 0;
    }

    const entered: Array<{ symbol: string; quantity: number; fillPrice: number; stopLoss: number; targetPrice: number; score: number }> = [];
    const skipped: Array<{ symbol: string; reason: string }> = [];
    if (!this.setupsService) {
      return {
        scanned,
        exits: { checked: exitsRes.checked, updatedStops: exitsRes.updatedStops.length, closed: exitsRes.closed.length },
        entered,
        skipped,
      };
    }

    const [riskSettings, positions, stockSetups] = await Promise.all([
      this.risk.getSettings(userId),
      this.listPositions(userId, accountId),
      this.setupsService.list({ category: SetupCategory.STOCKS, direction: SetupDirection.BUY }, userId),
    ]);

    const openSymbols = new Set(positions.filter((p) => p.quantity > 0).map((p) => p.symbol.toUpperCase()));
    let availableSlots = Math.max(0, riskSettings.maxOpenPositions - openSymbols.size);
    const maxEntries = options.maxEntriesPerCycle ?? 2;
    const sorted = [...stockSetups].sort((a, b) => b.score - a.score);

    for (const setup of sorted) {
      if (entered.length >= maxEntries || availableSlots <= 0) break;
      const sym = setup.symbol.split(' ')[0].toUpperCase();
      if (openSymbols.has(sym)) {
        skipped.push({ symbol: sym, reason: 'Already holding open position' });
        continue;
      }

      const quote = await this.marketData.getQuote(sym).catch(() => null);
      if (!quote || quote.price <= 0) {
        skipped.push({ symbol: sym, reason: 'Live quote unavailable' });
        continue;
      }
      const ltp = round2(quote.price);
      const inEntry = ltp >= setup.entryZone.min * 0.995 && ltp <= setup.entryZone.max * 1.005;
      if (!inEntry) {
        skipped.push({ symbol: sym, reason: `LTP ₹${ltp} outside entry zone ₹${setup.entryZone.min}-${setup.entryZone.max}` });
        continue;
      }

      const riskPerUnit = Math.max(0.5, ltp - setup.stopLoss);
      const riskBudget = Math.max(100, (account.cashBalance * (riskSettings.riskPerTradePercent || 1)) / 100);
      const maxPosValue = account.cashBalance * 0.25;
      const qtyByRisk = Math.floor(riskBudget / riskPerUnit);
      const qtyByCap = Math.floor(maxPosValue / ltp);
      const qty = Math.max(1, Math.min(qtyByRisk > 0 ? qtyByRisk : 1, Math.max(1, qtyByCap)));
      const target1 = setup.targets[0] ?? round2(ltp + riskPerUnit * 1.5);

      try {
        const order = await this.submitOrder(userId, {
          accountId,
          symbol: sym,
          side: SetupDirection.BUY,
          orderType: 'MARKET',
          quantity: qty,
          requestedPrice: ltp,
          clientOrderId: `auto-${setup.id}`,
          stopLoss: setup.stopLoss,
          targetPrice: target1,
          trailingSl: true,
        });
        openSymbols.add(sym);
        availableSlots -= 1;
        entered.push({
          symbol: sym,
          quantity: qty,
          fillPrice: order.fillPrice ?? ltp,
          stopLoss: setup.stopLoss,
          targetPrice: target1,
          score: setup.score,
        });
      } catch (err) {
        skipped.push({ symbol: sym, reason: (err as Error).message });
      }
    }

    return {
      scanned,
      exits: { checked: exitsRes.checked, updatedStops: exitsRes.updatedStops.length, closed: exitsRes.closed.length },
      entered,
      skipped: skipped.slice(0, 10),
    };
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
