import { PaperProposal, PaperProposalSchema } from '../database/schemas/paper-proposal.schema';
import { PaperWaiting, PaperWaitingSchema } from '../database/schemas/paper-waiting.schema';
import mongoose, { Connection, Model } from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { SetupDirection } from '@atp/types';
import { Types } from 'mongoose';
import { PaperAccount, PaperAccountSchema } from '../database/schemas/paper-account.schema';
import { PaperOrder, PaperOrderSchema } from '../database/schemas/paper-order.schema';
import { PaperLedgerEntry, PaperLedgerEntrySchema } from '../database/schemas/paper-ledger-entry.schema';
import { PaperTradingService } from './paper-trading.service';
import { reconcileAccount, round2 } from './paper-fill';
import { expiryDates, INDEX_CONTRACTS } from './derivatives';

jest.setTimeout(180_000);

describe('PaperTradingService ledger (replica set)', () => {
  let replSet: MongoMemoryReplSet;
  let conn: Connection;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let accountModel: Model<any>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let orderModel: Model<any>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let ledgerModel: Model<any>;
  let service: PaperTradingService;
  const userId = new Types.ObjectId().toString();

  beforeAll(async () => {
    replSet = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
    conn = await mongoose.createConnection(replSet.getUri()).asPromise();
    accountModel = conn.model(PaperAccount.name, PaperAccountSchema as any);
    orderModel = conn.model(PaperOrder.name, PaperOrderSchema as any);
    ledgerModel = conn.model(PaperLedgerEntry.name, PaperLedgerEntrySchema as any);
    await Promise.all([accountModel.init(), orderModel.init(), ledgerModel.init()]);
  });

  afterAll(async () => {
    await conn?.close();
    await replSet?.stop();
  });

  beforeEach(async () => {
    jest.restoreAllMocks();
    await Promise.all([accountModel.deleteMany({}), orderModel.deleteMany({}), ledgerModel.deleteMany({})]);
    const freshProvider = {
      getQuote: async (symbol: string) => ({ symbol, price: 1000, asOf: new Date(), source: 'TEST', label: 'DEVELOPMENT' }),
    };
    service = new PaperTradingService(
      accountModel as never,
      orderModel as never,
      ledgerModel as never,
      freshProvider as never,
      { getSettings: jest.fn().mockResolvedValue({ dailyLossLimit: 3000, maxOpenPositions: 5 }) } as never,
    );
  });

  async function readAccount(id: string): Promise<{ cashBalance: number; reservedCash: number } | null> {
    return (await accountModel.findById(id).lean()) as unknown as { cashBalance: number; reservedCash: number } | null;
  }

  async function newAccount(initial = 100000) {
    return service.createAccount(userId, 'Test', initial);
  }

  function buy(accountId: string, clientOrderId: string, quantity = 10) {
    return service.submitOrder(userId, {
      accountId,
      symbol: 'RELIANCE',
      side: SetupDirection.BUY,
      orderType: 'MARKET',
      quantity,
      requestedPrice: 1000,
      clientOrderId,
    });
  }

  it('releases exactly the futures margin it blocked, even after the margin setting changes', async () => {
    let price = 1000;
    let futureMarginPct = 20;
    const trader = new PaperTradingService(
      accountModel as never,
      orderModel as never,
      ledgerModel as never,
      { getQuote: async (symbol: string) => ({ symbol, price, asOf: new Date(), source: 'TEST', label: 'DEVELOPMENT' }) } as never,
      { getSettings: jest.fn().mockResolvedValue({ dailyLossLimit: 100000, maxOpenPositions: 5 }) } as never,
      undefined, undefined, undefined, undefined, undefined, undefined, undefined,
      { findOne: jest.fn(async () => ({ futureMarginPct })) } as never,
    );
    const lot = INDEX_CONTRACTS.NIFTY.lotSize;
    const symbol = `NIFTY-${expiryDates('NIFTY', 'FUTURE', new Date())[0].replace(/-/g, '')}-FUT`;
    const account = await newAccount(100000);
    const order = { accountId: account.id, symbol, side: SetupDirection.BUY, orderType: 'MARKET' as const, quantity: lot, requestedPrice: 1000 };
    const cash = async () => (await readAccount(account.id))!;

    const first = await trader.submitOrder(userId, { ...order, clientOrderId: 'margin-000001' });
    expect((await cash()).cashBalance).toBeCloseTo(100000 - first.fillPrice! * lot * 0.2 - first.charges, 1);

    futureMarginPct = 10;
    price = 890;
    const second = await trader.submitOrder(userId, { ...order, requestedPrice: 890, clientOrderId: 'margin-000002' });
    const rates = (await orderModel.find({}).sort({ createdAt: 1 })).map((o) => o.marginRate);
    expect(rates).toEqual([0.2, 0.1]);
    const held = (await trader.listPositions(userId, account.id))[0];
    expect(held.marginRate).toBeGreaterThan(0.1);
    expect(held.marginRate).toBeLessThan(0.2);

    const sale = await trader.closePosition(userId, account.id, symbol, 'margin-close-1');
    const charges = first.charges + second.charges + sale.charges;
    const gross = (sale.fillPrice! - held.averagePrice) * 2 * lot;
    const after = await cash();
    expect(after.cashBalance).toBeCloseTo(100000 - charges + gross, 0);
    expect(after.reservedCash).toBe(0);
  });

  describe('closing futures on a margin shortfall', () => {
    const lot = INDEX_CONTRACTS.NIFTY.lotSize;
    const symbol = `NIFTY-${expiryDates('NIFTY', 'FUTURE', new Date(), 2)[1].replace(/-/g, '')}-FUT`;

    /** One NIFTY future lot bought at about 1,000 out of ₹20,000, then the index moved to `later`. */
    async function afterMove(later: number, closeOnShortfall: boolean) {
      let price = 1000;
      const trader = new PaperTradingService(
        accountModel as never,
        orderModel as never,
        ledgerModel as never,
        { getQuote: async (s: string) => ({ symbol: s, price, asOf: new Date(), source: 'TEST', label: 'DEVELOPMENT' }) } as never,
        { getSettings: jest.fn().mockResolvedValue({ dailyLossLimit: 100000, maxOpenPositions: 5 }) } as never,
        undefined, undefined, undefined, undefined, undefined, undefined, undefined,
        { findOne: jest.fn(async () => ({ closeOnShortfall })) } as never,
      );
      const account = await newAccount(20000);
      await trader.submitOrder(userId, { accountId: account.id, symbol, side: SetupDirection.BUY, orderType: 'MARKET', quantity: lot, requestedPrice: 1000, clientOrderId: 'short-000001' });
      price = later;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const result = await (trader as any).runExitEvaluation(userId, account.id);
      return { result, held: (await trader.listPositions(userId, account.id))[0].quantity };
    }

    it('sells the future once cash and margin less the loss no longer cover its margin', async () => {
      const { result, held } = await afterMove(700, true);
      expect(result.errors).toEqual([]);
      expect(result.closed).toEqual([expect.objectContaining({ symbol, reason: 'MARGIN_SHORTFALL' })]);
      expect(held).toBe(0);
    });

    it('keeps it while the margin is still covered', async () => {
      expect((await afterMove(900, true)).held).toBe(lot);
    });

    it('does nothing when the setting is off', async () => {
      expect((await afterMove(700, false)).held).toBe(lot);
    });
  });

  it('with a volume limit, a market buy fills only its share and an exit still fills in full', async () => {
    const limited = new PaperTradingService(
      accountModel as never,
      orderModel as never,
      ledgerModel as never,
      {
        getQuote: async (symbol: string) => ({ symbol, price: 1000, asOf: new Date(), source: 'TEST', label: 'DEVELOPMENT' }),
        getCandles: async () => [{ time: new Date(), open: 1000, high: 1000, low: 1000, close: 1000, volume: 400 }],
      } as never,
      { getSettings: jest.fn().mockResolvedValue({ dailyLossLimit: 3000, maxOpenPositions: 5 }) } as never,
      undefined, undefined, undefined, undefined, undefined, undefined, undefined,
      { findOne: jest.fn().mockResolvedValue({ volumeSharePct: 1 }) } as never,
    );
    const account = await newAccount();
    const order = { accountId: account.id, symbol: 'RELIANCE', orderType: 'MARKET' as const, requestedPrice: 1000 };
    const request = { ...order, side: SetupDirection.BUY, quantity: 10, clientOrderId: 'vol-buy-000001' };

    const bought = await limited.submitOrder(userId, request);
    expect([bought.quantity, bought.requestedQuantity]).toEqual([4, 10]);
    // Sending the same request again returns the same order instead of a conflict.
    expect((await limited.submitOrder(userId, request)).id).toBe(bought.id);

    await buy(account.id, 'vol-buy-000002', 10);
    const exit = await limited.submitOrder(userId, {
      ...order, side: SetupDirection.SELL, quantity: 14, clientOrderId: 'vol-exit-000001', exitReason: 'STOP_LOSS',
    });
    expect(exit.quantity).toBe(14);
  });

  it('fills a waiting limit order once the price reaches it, only on the day it was placed', async () => {
    let price = 1000;
    const trader = new PaperTradingService(
      accountModel as never,
      orderModel as never,
      ledgerModel as never,
      { getQuote: async (symbol: string) => ({ symbol, price, asOf: new Date(), source: 'TEST', label: 'DEVELOPMENT' }) } as never,
      { getSettings: jest.fn().mockResolvedValue({ dailyLossLimit: 3000, maxOpenPositions: 5 }) } as never,
    );
    const account = await newAccount();
    const order = { accountId: account.id, symbol: 'RELIANCE', orderType: 'LIMIT' as const, quantity: 10 };
    const statusOf = async (id: string) => (await orderModel.findById(id))?.status;
    const buyAt = await trader.submitOrder(userId, { ...order, side: SetupDirection.BUY, requestedPrice: 900, clientOrderId: 'lim-buy-000001' });
    const stale = await trader.submitOrder(userId, { ...order, side: SetupDirection.BUY, requestedPrice: 900, clientOrderId: 'lim-buy-000002' });
    await orderModel.collection.updateOne({ _id: new Types.ObjectId(stale.id) }, { $set: { createdAt: new Date(Date.now() - 2 * 86_400_000) } });

    await trader.fillPendingLimitOrders();
    expect(await statusOf(buyAt.id)).toBe('PENDING');

    price = 890;
    await trader.fillPendingLimitOrders();
    await trader.fillPendingLimitOrders();
    const filled = await orderModel.findById(buyAt.id);
    expect([filled?.status, filled?.fillPrice]).toEqual(['FILLED', 890]);
    expect(await statusOf(stale.id)).toBe('CANCELLED');
    expect(await ledgerModel.countDocuments({ orderId: filled?._id })).toBe(1);
    const afterBuy = await readAccount(account.id);
    expect(afterBuy?.cashBalance).toBe(round2(100000 - 8900 - filled!.charges));
    // Neither the filled order nor the expired one holds money back.
    expect(afterBuy?.reservedCash).toBe(0);

    const sellAt = await trader.submitOrder(userId, { ...order, side: SetupDirection.SELL, requestedPrice: 950, clientOrderId: 'lim-sell-000001' });
    await trader.fillPendingLimitOrders();
    expect(await statusOf(sellAt.id)).toBe('PENDING');
    price = 960;
    await trader.fillPendingLimitOrders();
    expect(await statusOf(sellAt.id)).toBe('FILLED');
    expect((await trader.reconcile(userId, account.id)).balanced).toBe(true);
  });

  it('cancels a limit order left from an earlier day even when the market is closed', async () => {
    jest.useFakeTimers({
      now: new Date('2026-12-31T10:00:00+05:30'),
      doNotFake: ['hrtime', 'nextTick', 'performance', 'queueMicrotask', 'setImmediate', 'clearImmediate', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'],
    });
    const account = await newAccount();
    const waiting = await service.submitOrder(userId, {
      accountId: account.id, symbol: 'RELIANCE', side: SetupDirection.BUY, orderType: 'LIMIT', quantity: 10,
      requestedPrice: 900, clientOrderId: 'lim-old-000001',
    });
    expect((await readAccount(account.id))?.reservedCash).toBeGreaterThan(0);
    process.env.ENFORCE_MARKET_HOURS_IN_TEST = 'true';
    try {
      // After the close on the same day the order is still today's, so it stays.
      jest.setSystemTime(new Date('2026-12-31T20:00:00+05:30'));
      await service.fillPendingLimitOrders();
      expect((await orderModel.findById(waiting.id))?.status).toBe('PENDING');

      jest.setSystemTime(new Date('2027-01-01T00:05:00+05:30'));
      await service.fillPendingLimitOrders();
      expect((await service.listOrders(userId, account.id))[0].cancelReason).toBe('Not filled on its day');
      expect((await orderModel.findById(waiting.id))?.status).toBe('CANCELLED');
      expect((await readAccount(account.id))?.reservedCash).toBe(0);
    } finally {
      delete process.env.ENFORCE_MARKET_HOURS_IN_TEST;
      jest.useRealTimers();
    }
  });

  it('an exit that names no product takes the product of the position it closes', async () => {
    // Intraday buys stop in the afternoon, so the clock is set to a morning.
    jest.useFakeTimers({
      now: new Date('2026-12-31T10:00:00+05:30'),
      doNotFake: ['hrtime', 'nextTick', 'performance', 'queueMicrotask', 'setImmediate', 'clearImmediate', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'],
    });
    const account = await newAccount();
    const order = { accountId: account.id, symbol: 'RELIANCE', orderType: 'MARKET' as const, requestedPrice: 1000 };
    await service.submitOrder(userId, { ...order, side: SetupDirection.BUY, quantity: 10, clientOrderId: 'prod-buy-000001', product: 'MIS' });
    const sell = await service.submitOrder(userId, { ...order, side: SetupDirection.SELL, quantity: 10, clientOrderId: 'prod-sell-000001' });
    expect(sell.product).toBe('MIS');
    jest.useRealTimers();
  });

  it('a MARKET BUY writes one order, one ledger entry, and a balance that reconciles', async () => {
    const account = await newAccount();
    await buy(account.id, 'order-000001');

    const deltas = (await ledgerModel.find({ accountId: new Types.ObjectId(account.id) }).lean()).map((e) => e.cashDelta);
    expect(await orderModel.countDocuments({ accountId: new Types.ObjectId(account.id) })).toBe(1);
    expect(deltas).toHaveLength(1);
    const stored = await readAccount(account.id);
    expect(stored?.cashBalance).toBe(reconcileAccount(100000, deltas));
  });

  it('leaves no order and no balance change when the ledger write fails mid-fill', async () => {
    const account = await newAccount();
    jest.spyOn(ledgerModel, 'create').mockRejectedValueOnce(new Error('simulated write failure'));

    await expect(buy(account.id, 'order-000002')).rejects.toThrow('simulated write failure');

    expect(await orderModel.countDocuments({ accountId: new Types.ObjectId(account.id) })).toBe(0);
    expect(await ledgerModel.countDocuments({ accountId: new Types.ObjectId(account.id) })).toBe(0);
    const stored = await readAccount(account.id);
    expect(stored?.cashBalance).toBe(100000);
  });

  it('two concurrent BUYs that together exceed cash: exactly one succeeds and cash never goes negative', async () => {
    const account = await newAccount(100000);
    // Each order needs about 70k; both are affordable alone, not together.
    const results = await Promise.allSettled([
      buy(account.id, 'order-000003', 70),
      buy(account.id, 'order-000004', 70),
    ]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect((rejected[0].reason as { response?: { code?: string } }).response?.code).toBe('INSUFFICIENT_VIRTUAL_CASH');
    const stored = await readAccount(account.id);
    expect(stored?.cashBalance).toBeGreaterThanOrEqual(0);
  });

  it('reconcile reports a balanced account after buys, a sell, and a cancelled LIMIT buy', async () => {
    const account = await newAccount();
    await buy(account.id, 'recon-buy-000001', 10);
    await buy(account.id, 'recon-buy-000002', 5);
    await service.submitOrder(userId, {
      accountId: account.id,
      symbol: 'RELIANCE',
      side: SetupDirection.SELL,
      orderType: 'MARKET',
      quantity: 4,
      requestedPrice: 1000,
      clientOrderId: 'recon-sell-000001',
    });
    const limit = await service.submitOrder(userId, {
      accountId: account.id,
      symbol: 'RELIANCE',
      side: SetupDirection.BUY,
      orderType: 'LIMIT',
      quantity: 3,
      requestedPrice: 900,
      clientOrderId: 'recon-limit-000001',
    });
    await service.cancelOrder(userId, limit.id);

    const report = await service.reconcile(userId, account.id);
    expect(report.balanced).toBe(true);
    expect(report.expectedCash).toBe(report.actualCash);
  });

  it('two concurrent MARKET SELLs for all held units: exactly one succeeds', async () => {
    const account = await newAccount();
    await buy(account.id, 'sell-race-buy-01', 10);
    const sell = (clientOrderId: string) =>
      service.submitOrder(userId, {
        accountId: account.id,
        symbol: 'RELIANCE',
        side: SetupDirection.SELL,
        orderType: 'MARKET',
        quantity: 10,
        requestedPrice: 1000,
        clientOrderId,
      });

    const results = await Promise.allSettled([sell('sell-race-sell-01'), sell('sell-race-sell-02')]);

    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const rejected = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
    expect(rejected).toHaveLength(1);
    expect((rejected[0].reason as { response?: { code?: string } }).response?.code).toBe('INSUFFICIENT_HOLDINGS');
  });

  function limitBuy(accountId: string, clientOrderId: string, quantity: number) {
    return service.submitOrder(userId, {
      accountId,
      symbol: 'RELIANCE',
      side: SetupDirection.BUY,
      orderType: 'LIMIT',
      quantity,
      requestedPrice: 1000,
      clientOrderId,
    });
  }

  it('two concurrent LIMIT BUYs that together exceed cash: exactly one is accepted', async () => {
    const account = await newAccount(100000);
    const results = await Promise.allSettled([
      limitBuy(account.id, 'limit-race-000001', 70),
      limitBuy(account.id, 'limit-race-000002', 70),
    ]);

    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const rejected = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
    expect(rejected).toHaveLength(1);
    expect((rejected[0].reason as { response?: { code?: string } }).response?.code).toBe('INSUFFICIENT_VIRTUAL_CASH');
    const stored = await readAccount(account.id);
    const pending = await orderModel.find({ accountId: new Types.ObjectId(account.id), status: 'PENDING' }).lean();
    expect(stored?.reservedCash).toBe(round2(pending.reduce((t, o) => t + (o.reservedAmount ?? 0), 0)));
    expect(stored?.reservedCash ?? 0).toBeLessThanOrEqual(stored?.cashBalance ?? 0);
  });

  it('cancelling a pending LIMIT BUY while another is placed leaves reserved cash equal to open reservations', async () => {
    const account = await newAccount(100000);
    const first = await limitBuy(account.id, 'cancel-race-000001', 70);
    await Promise.allSettled([
      service.cancelOrder(userId, first.id),
      limitBuy(account.id, 'cancel-race-000002', 70),
    ]);

    const stored = await readAccount(account.id);
    const pending = await orderModel.find({ accountId: new Types.ObjectId(account.id), status: 'PENDING' }).lean();
    expect(stored?.reservedCash).toBe(round2(pending.reduce((t, o) => t + (o.reservedAmount ?? 0), 0)));
  });

  /** A strategy lab position is bought with a stop and no target, and sold by the strategy's own rule. */
  it('auto-trade buys a lab signal and sells it when the strategy rule says so', async () => {
    let exit = false;
    let price = 1000;
    const rising = Array.from({ length: 260 }, (_, i) => ({ time: new Date(Date.now() - (261 - i) * 86_400_000), close: 100 + i }));
    const market = {
      getQuote: async (symbol: string) => ({ symbol, price, asOf: new Date(), source: 'TEST', label: 'DEVELOPMENT' }),
      getCandles: async () => rising,
    };
    const lab = {
      tradableSignals: async () => [{ strategyId: 'MOMENTUM_6M', strategyName: '6-Month Momentum', symbol: 'RELIANCE', close: 1000, stop: 900, barDate: '2026-01-05' }],
      exitDue: async () => exit,
    };
    const bot = new PaperTradingService(
      accountModel as never,
      orderModel as never,
      ledgerModel as never,
      market as never,
      { getSettings: jest.fn().mockResolvedValue({ dailyLossLimit: 3000, maxOpenPositions: 5, riskPerTradePercent: 1 }) } as never,
      undefined,
      { list: async () => [] } as never,
      undefined,
      undefined,
      lab as never,
    );
    jest.spyOn(bot as never, 'assertMarketOpen').mockImplementation((() => undefined) as never);
    const account = await bot.createAccount(userId, 'Lab', 100000);

    const first = await bot.runAiAutoTradeCycle(userId, account.id);
    expect(first.entered).toEqual([expect.objectContaining({ symbol: 'RELIANCE', stopLoss: 900 })]);
    const buyOrder = await orderModel.findOne({ accountId: new Types.ObjectId(account.id), side: 'BUY' }).lean();
    expect(buyOrder).toMatchObject({ labStrategy: 'MOMENTUM_6M', stopLoss: 900 });

    // No target: a large rise alone does not sell.
    price = 1300;
    expect((await bot.evaluateTrailingExits(userId, account.id)).closed).toEqual([]);

    exit = true;
    const out = await bot.evaluateTrailingExits(userId, account.id);
    expect(out.closed).toEqual([expect.objectContaining({ symbol: 'RELIANCE', reason: 'STRATEGY_EXIT' })]);

    // The same signal is not bought twice.
    exit = false;
    expect((await bot.runAiAutoTradeCycle(userId, account.id)).entered).toEqual([]);
  });

  it('replaces the stop-loss and target of an open position, and clears them', async () => {
    const account = await newAccount();
    await service.submitOrder(userId, {
      accountId: account.id, symbol: 'RELIANCE', side: SetupDirection.BUY, orderType: 'MARKET',
      quantity: 2, requestedPrice: 1000, clientOrderId: 'lvl-buy-000001', stopLoss: 900,
    });
    await buy(account.id, 'lvl-buy-000002', 3);

    await expect(service.setLevels(userId, account.id, 'RELIANCE', { stopLoss: 1100 })).rejects.toThrow('below the current price');
    await expect(service.setLevels(userId, account.id, 'RELIANCE', { targetPrice: 950 })).rejects.toThrow('above the current price');
    await expect(service.setLevels(userId, account.id, 'TCS', { stopLoss: 900 })).rejects.toThrow('No open position');
    await expect(service.setLevels('6b35c6f4d43eff7b83a699c7', account.id, 'RELIANCE', {})).rejects.toThrow('Access denied');

    const changed = await service.setLevels(userId, account.id, 'reliance', { stopLoss: 950, targetPrice: 1200 });
    expect([changed.stopLoss, changed.targetPrice, changed.quantity]).toEqual([950, 1200, 3]);

    // Clearing removes the older order's stop too, so nothing is left watching.
    await service.setLevels(userId, account.id, 'RELIANCE', { stopLoss: null, targetPrice: null });
    const buys = await orderModel.find({ accountId: new Types.ObjectId(account.id), side: 'BUY' }).lean();
    expect(buys.filter((o) => o.stopLoss || o.targetPrice)).toEqual([]);
  });

  it('removes an empty portfolio but never one holding something, or the last one', async () => {
    const keep = await newAccount();
    await expect(service.deleteAccount(userId, keep.id)).rejects.toThrow('only portfolio');

    const extra = await newAccount();
    await buy(extra.id, 'del-buy-000001', 1);
    await expect(service.deleteAccount(userId, extra.id)).rejects.toThrow('Sell the open positions');
    await expect(service.deleteAccount('6b35c6f4d43eff7b83a699c7', extra.id)).rejects.toThrow('Access denied');

    await service.submitOrder(userId, {
      accountId: extra.id, symbol: 'RELIANCE', side: SetupDirection.SELL, orderType: 'MARKET',
      quantity: 1, requestedPrice: 1000, clientOrderId: 'del-sell-000001', exitReason: 'MANUAL',
    });
    await service.deleteAccount(userId, extra.id);

    expect((await service.listAccounts(userId)).map((a) => a.id)).toEqual([keep.id]);
    await expect(buy(extra.id, 'del-buy-000002', 1)).rejects.toThrow('not found');
    // History stays.
    expect(await orderModel.countDocuments({ accountId: new Types.ObjectId(extra.id) })).toBe(2);
  });

  it('runs auto-trade on the server only for portfolios that asked for it, while the market is open', async () => {
    const on = await newAccount();
    await newAccount();
    expect((await service.getAccount(userId, on.id)).autoTrade).toBe(false);
    expect((await service.setAutoTrade(userId, on.id, { enabled: true })).autoTrade).toBe(true);
    await expect(service.setAutoTrade('6b35c6f4d43eff7b83a699c7', on.id, { enabled: false })).rejects.toThrow('Access denied');
    const run = jest.spyOn(service, 'runAiAutoTradeCycle').mockResolvedValue({} as never);

    await service.sweepAutoTrades(false);
    expect(run).not.toHaveBeenCalled();

    await service.sweepAutoTrades(true);
    expect(run.mock.calls).toEqual([[userId, on.id, { refreshScan: true, maxEntriesPerCycle: 2 }]]);
  });

  it('holds an auto buy for approval, then buys it once or drops it', async () => {
    const proposals = conn.model(PaperProposal.name, PaperProposalSchema as any);
    await proposals.init();
    await proposals.deleteMany({});
    const bot = new PaperTradingService(
      accountModel as never,
      orderModel as never,
      ledgerModel as never,
      { getQuote: async (symbol: string) => ({ symbol, price: 1000, asOf: new Date(), source: 'TEST', label: 'DEVELOPMENT' }) } as never,
      { getSettings: jest.fn().mockResolvedValue({ dailyLossLimit: 3000, maxOpenPositions: 5 }) } as never,
      undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined,
      proposals as never,
    );
    jest.spyOn(bot as never, 'assertMarketOpen').mockImplementation((() => undefined) as never);
    const account = await bot.createAccount(userId, 'Ask first', 100000);
    await bot.setAutoTrade(userId, account.id, { approval: true });
    const request = (symbol: string) => ({
      accountId: account.id, symbol, side: SetupDirection.BUY, orderType: 'MARKET' as const,
      quantity: 2, requestedPrice: 990, clientOrderId: `auto-${symbol}-1`, stopLoss: 900, targetPrice: 1200,
    });
    const autoBuy = (symbol: string) => (bot as any).autoBuy(userId, request(symbol));

    await expect(autoBuy('RELIANCE')).rejects.toThrow('approval');
    await expect(autoBuy('RELIANCE')).rejects.toThrow('approval');
    await expect(autoBuy('TCS')).rejects.toThrow('approval');
    expect(await orderModel.countDocuments()).toBe(0);

    const waiting = await bot.listProposals(userId, account.id);
    expect(waiting.map((p) => [p.symbol, p.quantity, p.stopLoss])).toEqual([['RELIANCE', 2, 900], ['TCS', 2, 900]]);
    await expect(bot.decideProposal('6b35c6f4d43eff7b83a699c7', waiting[0].id, true)).rejects.toThrow('not found');

    await bot.decideProposal(userId, waiting[0].id, true);
    await bot.decideProposal(userId, waiting[1].id, false);

    const orders = await orderModel.find().lean();
    expect(orders.map((o) => [o.symbol, o.quantity, o.stopLoss])).toEqual([['RELIANCE', 2, 900]]);
    expect(await bot.listProposals(userId, account.id)).toEqual([]);
    await expect(bot.decideProposal(userId, waiting[0].id, true)).rejects.toThrow('not found');
  });

  it('waits for the price of a setup that is otherwise ready, then buys it once', async () => {
    const waits = conn.model(PaperWaiting.name, PaperWaitingSchema as any);
    await waits.init();
    await waits.deleteMany({});
    let price = 1040;
    const rising = Array.from({ length: 260 }, (_, i) => ({ time: new Date(Date.now() - (261 - i) * 86_400_000), close: 100 + i, high: 101 + i, low: 99 + i }));
    const setup = (id: string, symbol: string) => ({
      id, symbol, score: 80, entryZone: { min: 995, max: 1005 }, stopLoss: 970, targets: [1100], source: 'LIVE_STRATEGY_SCANNER',
    });
    const bot = new PaperTradingService(
      accountModel as never,
      orderModel as never,
      ledgerModel as never,
      { getQuote: async (symbol: string) => ({ symbol, price, asOf: new Date(), source: 'TEST', label: 'DEVELOPMENT' }), getCandles: async () => rising } as never,
      { getSettings: jest.fn().mockResolvedValue({ dailyLossLimit: 3000, maxOpenPositions: 5, riskPerTradePercent: 1 }) } as never,
      undefined,
      { list: async () => [setup('s1', 'RELIANCE'), setup('s2', 'TCS')] } as never,
      undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined,
      waits as never,
    );
    jest.spyOn(bot as never, 'assertMarketOpen').mockImplementation((() => undefined) as never);
    const account = await bot.createAccount(userId, 'Patient', 100000);

    // Off by default: the setup is only skipped.
    await bot.runAiAutoTradeCycle(userId, account.id);
    expect(await bot.listWaiting(userId, account.id)).toEqual([]);

    await bot.setAutoTrade(userId, account.id, { priceWait: 'RANGE', priceWaitBand: 0.5 });
    expect((await bot.runAiAutoTradeCycle(userId, account.id)).entered).toEqual([]);
    const waiting = await bot.listWaiting(userId, account.id);
    expect(waiting.map((w) => [w.symbol, w.entry, w.low, w.high])).toEqual([['RELIANCE', 1000, 995, 1005], ['TCS', 1000, 995, 1005]]);
    await expect(bot.cancelWaiting('6b35c6f4d43eff7b83a699c7', waiting[1].id)).rejects.toThrow('not found');
    await bot.cancelWaiting(userId, waiting[1].id);

    await bot.fillWaitingEntries();
    expect(await orderModel.countDocuments()).toBe(0);

    price = 1004;
    await bot.fillWaitingEntries();
    await bot.fillWaitingEntries();
    const orders = await orderModel.find().lean();
    expect(orders.map((o) => [o.symbol, o.clientOrderId, o.stopLoss])).toEqual([['RELIANCE', 'auto-s1', 970]]);
    expect(await bot.listWaiting(userId, account.id)).toEqual([]);

    // A removed entry does not come back on the next cycle.
    price = 1040;
    await bot.runAiAutoTradeCycle(userId, account.id);
    expect(await bot.listWaiting(userId, account.id)).toEqual([]);
  });

  it('with a fixed price, buys only when the price comes to it, and gives up once the stop is broken', async () => {
    const waits = conn.model(PaperWaiting.name, PaperWaitingSchema as any);
    await waits.deleteMany({});
    let price = 1040;
    const rising = Array.from({ length: 260 }, (_, i) => ({ time: new Date(Date.now() - (261 - i) * 86_400_000), close: 100 + i, high: 101 + i, low: 99 + i }));
    let list = [{ id: 'f1', symbol: 'RELIANCE', score: 80, entryZone: { min: 995, max: 1005 }, stopLoss: 970, targets: [1100], source: 'LIVE_STRATEGY_SCANNER' }];
    const bot = new PaperTradingService(
      accountModel as never,
      orderModel as never,
      ledgerModel as never,
      { getQuote: async (symbol: string) => ({ symbol, price, asOf: new Date(), source: 'TEST', label: 'DEVELOPMENT' }), getCandles: async () => rising } as never,
      { getSettings: jest.fn().mockResolvedValue({ dailyLossLimit: 3000, maxOpenPositions: 5, riskPerTradePercent: 1 }) } as never,
      undefined,
      { list: async () => list } as never,
      undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined,
      waits as never,
    );
    jest.spyOn(bot as never, 'assertMarketOpen').mockImplementation((() => undefined) as never);
    const account = await bot.createAccount(userId, 'Exact', 100000);
    await bot.setAutoTrade(userId, account.id, { priceWait: 'FIXED' });
    await bot.runAiAutoTradeCycle(userId, account.id);

    price = 1002;
    await bot.fillWaitingEntries();
    expect(await orderModel.countDocuments()).toBe(0);
    price = 999;
    await bot.fillWaitingEntries();
    expect(await orderModel.countDocuments({ symbol: 'RELIANCE' })).toBe(1);

    list = [{ ...list[0], id: 'f2', symbol: 'TCS' }];
    price = 1040;
    await bot.runAiAutoTradeCycle(userId, account.id);
    price = 960;
    await bot.fillWaitingEntries();
    price = 1000;
    await bot.fillWaitingEntries();
    expect(await orderModel.countDocuments({ symbol: 'TCS' })).toBe(0);
    expect(await bot.listWaiting(userId, account.id)).toEqual([]);
  });

  it('buys confirmed index option setups for a portfolio that asked, within its own limits', async () => {
    const proposals = conn.model(PaperProposal.name, PaperProposalSchema as any);
    await proposals.init();
    await proposals.deleteMany({});
    const expiry = expiryDates('BANKNIFTY', 'OPTION', new Date(Date.now() + 3 * 86_400_000))[0];
    const niftyExpiry = expiryDates('NIFTY', 'OPTION', new Date(Date.now() + 3 * 86_400_000))[0];
    const nifty = `NIFTY-${niftyExpiry.replace(/-/g, '')}-25300-CE`;
    const bank = `BANKNIFTY-${expiry.replace(/-/g, '')}-62900-CE`;
    const index = (underlying: string, strike: number, extra = {}) => ({
      underlying,
      status: 'SQUEEZE_CONFIRMED',
      reason: 'Writer Squeeze Breakout',
      live: true,
      candidate: { strike, optionType: 'CE', expiry: underlying === 'NIFTY' ? niftyExpiry : expiry, ltp: 100, lotSize: 65 },
      ...extra,
    });
    let indices = [index('NIFTY', 25300), index('BANKNIFTY', 62900, { live: false })];
    const refusals = { record: jest.fn() };
    const bot = new PaperTradingService(
      accountModel as never,
      orderModel as never,
      ledgerModel as never,
      { getQuote: async (symbol: string) => ({ symbol, price: symbol === 'NIFTY' ? 25300 : symbol === 'BANKNIFTY' ? 62900 : 100, asOf: new Date(), source: 'TEST', label: 'DEVELOPMENT' }) } as never,
      { getSettings: jest.fn().mockResolvedValue({ dailyLossLimit: 50000, maxOpenPositions: 5 }) } as never,
      undefined,
      { scanZth: async () => ({ indices }) } as never,
      undefined, undefined, undefined, undefined, undefined, undefined, undefined,
      proposals as never,
      undefined,
      refusals as never,
    );
    jest.spyOn(bot as never, 'assertMarketOpen').mockImplementation((() => undefined) as never);
    jest.spyOn(bot as never, 'quote').mockImplementation((async () => ({ price: 100, asOf: new Date(), source: 'TEST' })) as never);
    const account = await bot.createAccount(userId, 'Desk', 200000);
    const bought = async () => (await orderModel.find({ side: 'BUY', status: 'FILLED' }).lean()).map((o) => [o.symbol, o.quantity, o.stopLoss, o.targetPrice]);

    // By default the owner places each buy.
    await bot.sweepIndexDesk(true);
    expect(await bought()).toEqual([]);

    await bot.setIndexDesk(userId, account.id, { mode: 'AUTO', amountPerTrade: 14000, stopPct: 20, targetPct: 50, maxTradesPerDay: 1 });
    await bot.sweepIndexDesk(false);
    expect(await bought()).toEqual([]);

    await bot.sweepIndexDesk(true);
    await bot.sweepIndexDesk(true);
    // Two lots fit 14,000 at 100 x 65; the BANKNIFTY chain was not live.
    expect(await bought()).toEqual([[nifty, 130, 80, 150]]);
    expect((await bot.listOrders(userId, account.id))[0].source).toBe('AI - ZTH');

    // A second index is held back by the trades-a-day limit, then asked about rather than bought.
    indices = [index('BANKNIFTY', 62900)];
    await bot.sweepIndexDesk(true);
    expect((await bought()).length).toBe(1);
    await bot.setIndexDesk(userId, account.id, { mode: 'ASK', maxTradesPerDay: 3 });
    await bot.sweepIndexDesk(true);
    expect((await bought()).length).toBe(1);
    expect((await bot.listProposals(userId, account.id)).map((p) => p.symbol)).toEqual([bank]);
    expect((await bot.getAccount(userId, account.id)).indexDesk).toMatchObject({ mode: 'ASK', amountPerTrade: 14000, stopPct: 20 });

    // Another module buys only once switched on, within the expiry-day lot cap and above the cash floor.
    await orderModel.deleteMany({});
    await proposals.deleteMany({});
    const today = new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);
    const reversal = { strike: 25250, optionType: 'PE', expiry: niftyExpiry, ltp: 100, lotSize: 65 };
    indices = [index('NIFTY', 25300, { status: 'SCANNING', others: [{ module: 'TRAP', candidate: reversal }] })];
    await bot.setIndexDesk(userId, account.id, { mode: 'AUTO' });
    await bot.sweepIndexDesk(true);
    expect(await bought()).toEqual([]);

    await bot.setIndexDesk(userId, account.id, { modules: ['TRAP'], capitalFloor: 10_000_000 });
    await bot.sweepIndexDesk(true);
    expect(await bought()).toEqual([]);
    // What a limit turned down is noted with the levels it would have had.
    expect(refusals.record.mock.calls.at(-1)![1]).toMatchObject({ desk: 'ZTH', symbol: `NIFTY-${niftyExpiry.replace(/-/g, '')}-25250-PE`, gate: 'CASH_FLOOR', entry: 100, stop: 80, target: 150 });

    // A wall reversal has its own stop.
    await bot.setIndexDesk(userId, account.id, { capitalFloor: 0, trapStopPct: 30 });
    await bot.sweepIndexDesk(true);
    expect(await bought()).toEqual([[`NIFTY-${niftyExpiry.replace(/-/g, '')}-25250-PE`, 130, 70, 150]]);

    // On the day a contract expires, no more lots than the cap.
    await orderModel.deleteMany({});
    indices = [index('NIFTY', 25300, { status: 'SCANNING', others: [{ module: 'TRAP', candidate: { ...reversal, expiry: today } }] })];
    await bot.setIndexDesk(userId, account.id, { expiryDayMaxLots: 1 });
    jest.spyOn(bot as never, 'submitOrder').mockImplementation((async (_: string, request: { quantity: number }) => ({ quantity: request.quantity, requested: request })) as never);
    const spy = bot.submitOrder as unknown as jest.Mock;
    await bot.sweepIndexDesk(true);
    expect(spy.mock.calls[0][1].quantity).toBe(65);

    // Buying on the expiry day can be switched off altogether.
    spy.mockClear();
    await orderModel.deleteMany({});
    await bot.setIndexDesk(userId, account.id, { expiryDayTrades: false });
    await bot.sweepIndexDesk(true);
    expect(spy).not.toHaveBeenCalled();
  });

  it('books part of a tip buy at its earlier targets, moving the stop up behind it', async () => {
    let premium = 100;
    const bot = new PaperTradingService(
      accountModel as never,
      orderModel as never,
      ledgerModel as never,
      { getQuote: async (name: string) => ({ symbol: name, price: premium, asOf: new Date(), source: 'TEST', label: 'DEVELOPMENT' }) } as never,
      { getSettings: jest.fn().mockResolvedValue({ dailyLossLimit: 50000, maxOpenPositions: 5 }) } as never,
    );
    jest.spyOn(bot as never, 'assertMarketOpen').mockImplementation((() => undefined) as never);
    jest.spyOn(bot as never, 'quote').mockImplementation((async () => ({ price: premium, asOf: new Date(), source: 'TEST' })) as never);
    const account = await bot.createAccount(userId, 'Tip steps', 200000);
    await bot.submitOrder(userId, {
      accountId: account.id, symbol: 'INFY', side: SetupDirection.BUY, orderType: 'MARKET', quantity: 100, requestedPrice: 100,
      stopLoss: 90, targetPrice: 130, clientOrderId: 'tip-steps-000001',
      // Out of order, and one past the final target, which is left out.
      bookAt: [{ price: 120, pct: 25 }, { price: 110, pct: 50 }, { price: 140, pct: 25 }],
    });
    const held = async () => (await bot.listPositions(userId, account.id)).find((p) => p.symbol === 'INFY')?.quantity ?? 0;
    const stop = async () => (await orderModel.findOne({ clientOrderId: 'tip-steps-000001' }))?.stopLoss;

    premium = 111;
    await bot.evaluateTrailingExits(userId, account.id);
    expect(await held()).toBe(50);
    expect(await stop()).toBeGreaterThanOrEqual(100);

    premium = 121;
    await bot.evaluateTrailingExits(userId, account.id);
    expect(await held()).toBe(25);
    expect(await stop()).toBeGreaterThanOrEqual(110);

    premium = 131;
    await bot.evaluateTrailingExits(userId, account.id);
    expect(await held()).toBe(0);
  });

  it('moves a tip stop by the chosen trailing rule', async () => {
    let premium = 100;
    const bot = new PaperTradingService(
      accountModel as never,
      orderModel as never,
      ledgerModel as never,
      { getQuote: async (name: string) => ({ symbol: name, price: premium, asOf: new Date(), source: 'TEST', label: 'DEVELOPMENT' }) } as never,
      { getSettings: jest.fn().mockResolvedValue({ dailyLossLimit: 50000, maxOpenPositions: 5 }) } as never,
    );
    jest.spyOn(bot as never, 'assertMarketOpen').mockImplementation((() => undefined) as never);
    jest.spyOn(bot as never, 'quote').mockImplementation((async () => ({ price: premium, asOf: new Date(), source: 'TEST' })) as never);

    // A buy of 100 at 100 (filled at 100.05 with slippage) with stop 90, then the stop and holding after each price.
    const run = async (name: string, extra: Record<string, unknown>, prices: number[]) => {
      premium = 100;
      const account = await bot.createAccount(userId, name, 200000);
      const clientOrderId = `tip-${name}-000001`;
      await bot.submitOrder(userId, {
        accountId: account.id, symbol: 'INFY', side: SetupDirection.BUY, orderType: 'MARKET', quantity: 100, requestedPrice: 100,
        stopLoss: 90, targetPrice: 130, clientOrderId, ...extra,
      });
      const seen: Array<[number | undefined, number]> = [];
      for (const price of prices) {
        premium = price;
        await bot.evaluateTrailingExits(userId, account.id);
        seen.push([
          (await orderModel.findOne({ clientOrderId }))?.stopLoss,
          (await bot.listPositions(userId, account.id)).find((p) => p.symbol === 'INFY')?.quantity ?? 0,
        ]);
      }
      return seen;
    };
    const targets = [{ price: 110, pct: 0 }, { price: 120, pct: 0 }];

    // Each earlier target lifts the stop without selling anything.
    expect(await run('steps', { bookAt: targets, trailRule: 'TARGETS' }, [111, 121])).toEqual([[100.05, 100], [110, 100]]);
    expect(await run('cost', { bookAt: targets, trailRule: 'COST' }, [111, 121])).toEqual([[100.05, 100], [100.05, 100]]);
    // With trailing off a part sale leaves the tip's stop alone.
    expect(await run('off', { bookAt: [{ price: 110, pct: 50 }], trailRule: 'NONE' }, [111])).toEqual([[90, 50]]);
    // Five percent under the best price seen, never lower.
    expect(await run('percent', { trailPct: 5 }, [120, 116])).toEqual([[114, 100], [114, 100]]);
  });

  it('sets the part sales and trailing rule of a waiting tip buy when it fills', async () => {
    let premium = 100;
    const bot = new PaperTradingService(
      accountModel as never,
      orderModel as never,
      ledgerModel as never,
      { getQuote: async (name: string) => ({ symbol: name, price: premium, asOf: new Date(), source: 'TEST', label: 'DEVELOPMENT' }) } as never,
      { getSettings: jest.fn().mockResolvedValue({ dailyLossLimit: 50000, maxOpenPositions: 5 }) } as never,
    );
    jest.spyOn(bot as never, 'assertMarketOpen').mockImplementation((() => undefined) as never);
    jest.spyOn(bot as never, 'quote').mockImplementation((async () => ({ price: premium, asOf: new Date(), source: 'TEST' })) as never);
    const account = await bot.createAccount(userId, 'Waiting steps', 200000);
    const placed = await bot.submitOrder(userId, {
      accountId: account.id, symbol: 'INFY', side: SetupDirection.BUY, orderType: 'LIMIT', quantity: 100, requestedPrice: 90,
      stopLoss: 80, targetPrice: 130, clientOrderId: 'tip-waitsteps-000001',
      bookAt: [{ price: 110, pct: 50 }], trailRule: 'COST',
    });
    const order = async () => (await orderModel.findById(placed.id))!;
    const held = async () => (await bot.listPositions(userId, account.id)).find((p) => p.symbol === 'INFY')?.quantity ?? 0;

    premium = 89;
    await bot.fillPendingLimitOrders();
    expect(await held()).toBe(100);

    premium = 111;
    await bot.evaluateTrailingExits(userId, account.id);
    expect(await held()).toBe(50);
    // COST: the stop goes to what was paid, not to the target before.
    expect((await order()).stopLoss).toBe((await order()).fillPrice);
  });

  it('changes a waiting buy order, or buys it at once at the market price', async () => {
    const bot = new PaperTradingService(
      accountModel as never,
      orderModel as never,
      ledgerModel as never,
      { getQuote: async (name: string) => ({ symbol: name, price: 100, asOf: new Date(), source: 'TEST', label: 'DEVELOPMENT' }) } as never,
      { getSettings: jest.fn().mockResolvedValue({ dailyLossLimit: 50000, maxOpenPositions: 5 }) } as never,
    );
    jest.spyOn(bot as never, 'assertMarketOpen').mockImplementation((() => undefined) as never);
    jest.spyOn(bot as never, 'quote').mockImplementation((async () => ({ price: 100, asOf: new Date(), source: 'TEST' })) as never);
    const account = await bot.createAccount(userId, 'Waiting', 10000);
    const placed = await bot.submitOrder(userId, {
      accountId: account.id, symbol: 'INFY', side: SetupDirection.BUY, orderType: 'LIMIT', quantity: 10, requestedPrice: 90, clientOrderId: 'tip-waiting-000001',
    });
    const reserved = async () => (await accountModel.findById(account.id))?.reservedCash ?? 0;
    const before = await reserved();

    const changed = await bot.amendOrder(userId, placed.id, { quantity: 20, requestedPrice: 95, stopLoss: 85, targetPrice: 120 });
    expect(changed).toMatchObject({ status: 'PENDING', quantity: 20, requestedPrice: 95, stopLoss: 85, targetPrice: 120 });
    expect(await reserved()).toBeGreaterThan(before * 2);

    const held = await reserved();
    await expect(bot.amendOrder(userId, placed.id, { quantity: 500, requestedPrice: 95 })).rejects.toThrow('Insufficient');
    await expect(bot.amendOrder(userId, placed.id, { quantity: 20, requestedPrice: 95, stopLoss: 96 })).rejects.toThrow('below the order price');
    await expect(bot.amendOrder(new Types.ObjectId().toString(), placed.id, { quantity: 1, requestedPrice: 95 })).rejects.toThrow('not found');
    expect(await reserved()).toBe(held);

    const bought = await bot.fillOrderNow(userId, placed.id);
    expect(bought).toMatchObject({ status: 'FILLED', orderType: 'MARKET', quantity: 20, stopLoss: 85 });
    expect(bought.fillPrice).toBeGreaterThanOrEqual(100);
    expect(await reserved()).toBe(0);
    expect((await bot.listPositions(userId, account.id)).find((p) => p.symbol === 'INFY')?.quantity).toBe(20);
    await expect(bot.fillOrderNow(userId, placed.id)).rejects.toThrow('no longer waiting');
  });

  it('books part of an index desk position at T1 and T2, then the rest at the target', async () => {
    const expiry = expiryDates('NIFTY', 'OPTION', new Date(Date.now() + 3 * 86_400_000))[0];
    const symbol = `NIFTY-${expiry.replace(/-/g, '')}-25300-CE`;
    let premium = 100;
    const bot = new PaperTradingService(
      accountModel as never,
      orderModel as never,
      ledgerModel as never,
      { getQuote: async (name: string) => ({ symbol: name, price: 25300, asOf: new Date(), source: 'TEST', label: 'DEVELOPMENT' }) } as never,
      { getSettings: jest.fn().mockResolvedValue({ dailyLossLimit: 50000, maxOpenPositions: 5 }) } as never,
    );
    jest.spyOn(bot as never, 'assertMarketOpen').mockImplementation((() => undefined) as never);
    jest.spyOn(bot as never, 'quote').mockImplementation((async () => ({ price: premium, asOf: new Date(), source: 'TEST' })) as never);
    const account = await bot.createAccount(userId, 'Steps', 200000);
    await bot.setIndexDesk(userId, account.id, { t1SellPct: 34, t2SellPct: 34 });
    await bot.submitOrder(userId, {
      accountId: account.id, symbol, side: SetupDirection.BUY, orderType: 'MARKET', quantity: 195, requestedPrice: 100,
      stopLoss: 65, targetPrice: 160, clientOrderId: 'zth-steps-000001',
    });
    const held = async () => (await bot.listPositions(userId, account.id)).find((p) => p.symbol === symbol)?.quantity ?? 0;
    const stop = async () => (await orderModel.findOne({ clientOrderId: 'zth-steps-000001' }))?.stopLoss;

    premium = 119;
    await bot.evaluateTrailingExits(userId, account.id);
    expect(await held()).toBe(195);

    // T1 is a third of the way to the target: one lot goes and the stop moves to the cost.
    premium = 121;
    await bot.evaluateTrailingExits(userId, account.id);
    await bot.evaluateTrailingExits(userId, account.id);
    expect(await held()).toBe(130);
    expect(await stop()).toBeGreaterThanOrEqual(100);

    // T2: another lot, and the stop moves up to T1.
    premium = 141;
    await bot.evaluateTrailingExits(userId, account.id);
    expect(await held()).toBe(65);
    expect(await stop()).toBeGreaterThanOrEqual(120);

    premium = 161;
    await bot.evaluateTrailingExits(userId, account.id);
    expect(await held()).toBe(0);
    expect((await bot.reconcile(userId, account.id)).balanced).toBe(true);

    // A buy that waited for its price is booked in the same steps.
    premium = 100;
    await bot.submitOrder(userId, {
      accountId: account.id, symbol, side: SetupDirection.BUY, orderType: 'LIMIT', quantity: 195, requestedPrice: 90,
      stopLoss: 60, targetPrice: 150, clientOrderId: 'zth-steps-000002',
    });
    premium = 90;
    await bot.fillPendingLimitOrders();
    expect(await held()).toBe(195);
    premium = 111;
    await bot.evaluateTrailingExits(userId, account.id);
    expect(await held()).toBe(130);
  });

  it('runs the breakout desk by its own settings, and moves stops to cost after a target', async () => {
    jest.useFakeTimers({
      now: new Date('2026-12-31T10:00:00+05:30'),
      doNotFake: ['hrtime', 'nextTick', 'performance', 'queueMicrotask', 'setImmediate', 'clearImmediate', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'],
    });
    const expiry = expiryDates('NIFTY', 'OPTION', new Date(Date.now() + 3 * 86_400_000))[0];
    const contract = (strike: number) => `NIFTY-${expiry.replace(/-/g, '')}-${strike}-CE`;
    const signal = (extra: Record<string, unknown> = {}) => ({
      underlying: 'NIFTY',
      expiry,
      lotSize: 65,
      live: true,
      barTime: '2026-12-31T09:50:00+05:30',
      signals: { orb: { side: 'CE', tier: 'A' }, range: null },
      legs: { CE: [25250, 25300, 25350].map((strike) => ({ strike, optionType: 'CE', ltp: 100, stopLoss: 85, target: 130 })), PE: [] },
      ...extra,
    });
    const proposals = conn.model(PaperProposal.name, PaperProposalSchema as any);
    await proposals.init();
    await proposals.deleteMany({});
    let indices = [signal({ live: false })];
    const prices = new Map<string, number>();
    const bot = new PaperTradingService(
      accountModel as never,
      orderModel as never,
      ledgerModel as never,
      { getQuote: async (symbol: string) => ({ symbol, price: 25300, asOf: new Date(), source: 'TEST', label: 'DEVELOPMENT' }) } as never,
      { getSettings: jest.fn().mockResolvedValue({ dailyLossLimit: 50000, maxOpenPositions: 10 }) } as never,
      undefined,
      { scanComeBack: async () => ({ indices }) } as never,
      undefined, undefined, undefined, undefined, undefined, undefined, undefined,
      proposals as never,
    );
    jest.spyOn(bot as never, 'assertMarketOpen').mockImplementation((() => undefined) as never);
    jest.spyOn(bot as never, 'quote').mockImplementation((async (symbol: string) => ({ price: prices.get(symbol) ?? 100, asOf: new Date(), source: 'TEST' })) as never);
    const account = await bot.createAccount(userId, 'Breakout', 500000);
    const buys = () => orderModel.countDocuments({ side: 'BUY', status: 'FILLED' });

    await bot.setComeBackDesk(userId, account.id, { mode: 'AUTO', budget: 30000, maxSignalsPerDay: 1, moveToCost: true, stopPct: 20, targetR: 1.5 });
    // Nothing on the expiry day when that is switched off, or from a strategy that is off.
    await bot.setComeBackDesk(userId, account.id, { expiryDayTrades: false });
    indices = [signal({ expiry: '2026-12-31' })];
    await bot.sweepComeBackDesk(true);
    await bot.setComeBackDesk(userId, account.id, { expiryDayTrades: true, strategies: ['range'] });
    indices = [signal()];
    await bot.sweepComeBackDesk(true);
    expect(await buys()).toBe(0);
    await bot.setComeBackDesk(userId, account.id, { strategies: ['orb', 'range'] });
    indices = [signal({ live: false })];
    // A model price, then a bar that closed too long ago, are not bought on.
    await bot.sweepComeBackDesk(true);
    indices = [signal({ barTime: '2026-12-31T09:30:00+05:30' })];
    await bot.sweepComeBackDesk(true);
    indices = [signal()];
    await bot.sweepComeBackDesk(false);
    expect(await buys()).toBe(0);

    await bot.sweepComeBackDesk(true);
    await bot.sweepComeBackDesk(true);
    const orders = await orderModel.find({ side: 'BUY' }).sort({ createdAt: 1 }).lean();
    expect(orders.map((o) => [o.symbol, o.quantity, o.stopLoss, o.targetPrice])).toEqual([25250, 25300, 25350].map((k) => [contract(k), 65, 80, 130]));
    expect((await bot.listOrders(userId, account.id)).map((o) => o.source)).toEqual(['ComeBack ORB', 'ComeBack ORB', 'ComeBack ORB']);

    // One leg reaches its target: the others, in profit, can no longer lose.
    prices.set(contract(25250), 131);
    prices.set(contract(25300), 110);
    prices.set(contract(25350), 95);
    await bot.evaluateTrailingExits(userId, account.id);
    await bot.evaluateTrailingExits(userId, account.id);
    const stops = await Promise.all([25300, 25350].map(async (k) => (await orderModel.findOne({ side: 'BUY', symbol: contract(k) }))?.stopLoss));
    const cost = (await orderModel.findOne({ side: 'BUY', symbol: contract(25300) }))?.fillPrice;
    expect(cost).toBeGreaterThanOrEqual(100);
    expect(stops).toEqual([cost, 80]);

    // The put side is a second signal of the day.
    indices = [signal({ signals: { orb: { side: 'PE', tier: 'C' }, range: null }, legs: { CE: [], PE: [{ strike: 25300, optionType: 'PE', ltp: 100, stopLoss: 85, target: 130 }] } })];
    for (const k of [25300, 25350]) {
      prices.set(contract(k), 20);
      await bot.closePosition(userId, account.id, contract(k), `out-${k}-000`);
    }
    await bot.sweepComeBackDesk(true);
    expect(await buys()).toBe(3);

    // With room for it, ask first.
    await bot.setComeBackDesk(userId, account.id, { mode: 'ASK', maxSignalsPerDay: 3 });
    await bot.sweepComeBackDesk(true);
    expect(await buys()).toBe(3);
    expect((await bot.listProposals(userId, account.id)).length).toBe(1);

    // A day that has lost more than the limit buys nothing more.
    await bot.setComeBackDesk(userId, account.id, { mode: 'AUTO', dailyLossLimit: 1 });
    indices = [signal({ signals: { orb: null, range: { side: 'CE' } } })];
    prices.clear();
    prices.set(contract(25250), 100);
    await bot.sweepComeBackDesk(true);
    expect(await buys()).toBe(3);
    jest.useRealTimers();
  });

  it('keeps the breakout desk to its entry time, open legs, cool-downs and square-off time', async () => {
    jest.useFakeTimers({
      now: new Date('2026-12-31T10:00:00+05:30'),
      doNotFake: ['hrtime', 'nextTick', 'performance', 'queueMicrotask', 'setImmediate', 'clearImmediate', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'],
    });
    const expiry = expiryDates('NIFTY', 'OPTION', new Date(Date.now() + 3 * 86_400_000))[0];
    const signal = (signals: Record<string, unknown>, barTime = '2026-12-31T09:50:00+05:30') => ({
      underlying: 'NIFTY', expiry, lotSize: 65, live: true, barTime, signals,
      legs: {
        CE: [25250, 25300, 25350].map((strike) => ({ strike, optionType: 'CE', ltp: 100, stopLoss: 85, target: 130 })),
        PE: [{ strike: 25300, optionType: 'PE', ltp: 100, stopLoss: 85, target: 130 }],
      },
    });
    const callBreakout = { orb: { side: 'CE', tier: 'A' }, range: null };
    let indices = [signal(callBreakout)];
    const bot = new PaperTradingService(
      accountModel as never,
      orderModel as never,
      ledgerModel as never,
      { getQuote: async (symbol: string) => ({ symbol, price: 25300, asOf: new Date(), source: 'TEST', label: 'DEVELOPMENT' }) } as never,
      { getSettings: jest.fn().mockResolvedValue({ dailyLossLimit: 50000, maxOpenPositions: 10 }) } as never,
      undefined,
      { scanComeBack: async () => ({ indices }) } as never,
    );
    jest.spyOn(bot as never, 'assertMarketOpen').mockImplementation((() => undefined) as never);
    jest.spyOn(bot as never, 'quote').mockImplementation((async () => ({ price: 100, asOf: new Date(), source: 'TEST' })) as never);
    const account = await bot.createAccount(userId, 'Timed', 500000);
    const buys = () => orderModel.countDocuments({ side: 'BUY', status: 'FILLED' });
    const held = async () => (await bot.listPositions(userId, account.id)).filter((p) => p.quantity > 0);

    await bot.setComeBackDesk(userId, account.id, { mode: 'AUTO', budget: 30000, maxSignalsPerDay: 5, entryCutoff: '09:45' });
    await bot.sweepComeBackDesk(true);
    expect(await buys()).toBe(0);

    await bot.setComeBackDesk(userId, account.id, { entryCutoff: '15:15', maxOpenLegs: 2, reentryMinutes: 15, flipMinutes: 30 });
    await bot.sweepComeBackDesk(true);
    expect(await buys()).toBe(2);
    for (const [i, p] of (await held()).entries()) await bot.closePosition(userId, account.id, p.symbol, `cool-${i}-000`);

    indices = [signal({ orb: { side: 'PE', tier: 'A' }, range: null })];
    await bot.sweepComeBackDesk(true);
    indices = [signal({ orb: null, range: { side: 'CE' } })];
    await bot.sweepComeBackDesk(true);
    expect(await buys()).toBe(2);

    jest.setSystemTime(new Date('2026-12-31T10:16:00+05:30'));
    indices = [signal({ orb: null, range: { side: 'CE' } }, '2026-12-31T10:10:00+05:30')];
    await bot.sweepComeBackDesk(true);
    expect(await buys()).toBe(4);

    await bot.setComeBackDesk(userId, account.id, { squareOff: '10:20' });
    await bot.evaluateTrailingExits(userId, account.id);
    expect((await held()).length).toBe(2);
    jest.setSystemTime(new Date('2026-12-31T10:21:00+05:30'));
    await bot.evaluateTrailingExits(userId, account.id);
    expect(await held()).toEqual([]);
    await expect(
      bot.submitOrder(userId, { accountId: account.id, symbol: `NIFTY-${expiry.replace(/-/g, '')}-25250-CE`, side: SetupDirection.BUY, orderType: 'MARKET', quantity: 65, requestedPrice: 100, clientOrderId: 'cb-manual-late-1' }),
    ).rejects.toThrow('10:20');
    jest.useRealTimers();
  });

  it('notes each leg the breakout desk turns down, with the limit that did it', async () => {
    jest.useFakeTimers({
      now: new Date('2026-12-31T10:00:00+05:30'),
      doNotFake: ['hrtime', 'nextTick', 'performance', 'queueMicrotask', 'setImmediate', 'clearImmediate', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'],
    });
    const expiry = expiryDates('NIFTY', 'OPTION', new Date(Date.now() + 3 * 86_400_000))[0];
    const signal = (signals: Record<string, unknown>, on = expiry) => ({
      underlying: 'NIFTY', expiry: on, lotSize: 65, live: true, barTime: '2026-12-31T09:50:00+05:30', signals,
      legs: {
        CE: [25250, 25300, 25350].map((strike) => ({ strike, optionType: 'CE', ltp: 100, stopLoss: 85, target: 130 })),
        PE: [{ strike: 25300, optionType: 'PE', ltp: 100, stopLoss: 85, target: 130 }],
      },
    });
    const call = { orb: { side: 'CE', tier: 'A' }, range: null };
    let indices = [signal(call)];
    const refusals = { record: jest.fn() };
    const bot = new PaperTradingService(
      accountModel as never,
      orderModel as never,
      ledgerModel as never,
      { getQuote: async (symbol: string) => ({ symbol, price: 25300, asOf: new Date(), source: 'TEST', label: 'DEVELOPMENT' }) } as never,
      { getSettings: jest.fn().mockResolvedValue({ dailyLossLimit: 50000, maxOpenPositions: 10 }) } as never,
      undefined,
      { scanComeBack: async () => ({ indices }) } as never,
      undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined,
      refusals as never,
    );
    jest.spyOn(bot as never, 'assertMarketOpen').mockImplementation((() => undefined) as never);
    jest.spyOn(bot as never, 'quote').mockImplementation((async () => ({ price: 100, asOf: new Date(), source: 'TEST' })) as never);
    // One account buys by itself at a time, so each sweep's notes are its own.
    const noted = async (accountId: string) => {
      refusals.record.mockClear();
      await bot.sweepComeBackDesk(true);
      return refusals.record.mock.calls
        .filter(([account]) => account._id.toString() === accountId)
        .map(([, refusal]) => `${refusal.gate} ${refusal.symbol.split('-').slice(2).join('-')}`);
    };
    const desk = async (name: string, settings: Record<string, unknown>, cash = 500000) => {
      const account = await bot.createAccount(userId, name, cash);
      await bot.setComeBackDesk(userId, account.id, { mode: 'AUTO', budget: 30000, maxSignalsPerDay: 5, ...settings });
      return account.id;
    };
    const stop = (id: string) => bot.setComeBackDesk(userId, id, { mode: 'MANUAL' });
    const all = (gate: string) => [`${gate} 25250-CE`, `${gate} 25300-CE`, `${gate} 25350-CE`];

    const open = await desk('Legs', { maxOpenLegs: 2, maxSignalsPerDay: 1, reentryMinutes: 15 });
    expect(await noted(open)).toEqual(['OPEN_LEGS 25350-CE']);
    expect(refusals.record.mock.calls[0][1]).toMatchObject({ desk: 'COMEBACK', entry: 100, stop: 85, target: 130 });
    indices = [signal({ orb: null, range: { side: 'CE' } })];
    expect(await noted(open)).toEqual(all('DAILY_LIMIT'));
    for (const [i, p] of (await bot.listPositions(userId, open)).filter((x) => x.quantity > 0).entries()) await bot.closePosition(userId, open, p.symbol, `note-${i}-000`);
    await bot.setComeBackDesk(userId, open, { maxSignalsPerDay: 5 });
    expect(await noted(open)).toEqual(all('COOLING'));
    await stop(open);

    indices = [signal(call)];
    const poor = await desk('Small budget', { budget: 1000 });
    expect(await noted(poor)).toEqual(all('BUDGET'));
    await stop(poor);
    const capped = await desk('Capped', { capitalCap: 10000 });
    expect(await noted(capped)).toEqual(['CAPITAL_CAP 25300-CE', 'CAPITAL_CAP 25350-CE']);
    await stop(capped);
    const short = await desk('Short of cash', {}, 10000);
    expect(await noted(short)).toEqual(['ORDER_REFUSED 25300-CE', 'ORDER_REFUSED 25350-CE']);
    await stop(short);

    indices = [signal(call, '2026-12-31')];
    const noExpiry = await desk('No expiry day', { expiryDayTrades: false });
    expect(await noted(noExpiry)).toEqual(all('EXPIRY_OFF'));
    await stop(noExpiry);
    jest.useRealTimers();
  });

  it('notes what the index desk and the breakout desk turn down after a loss or past their other limits', async () => {
    jest.useFakeTimers({
      now: new Date('2026-12-31T10:00:00+05:30'),
      doNotFake: ['hrtime', 'nextTick', 'performance', 'queueMicrotask', 'setImmediate', 'clearImmediate', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'],
    });
    const expiry = expiryDates('NIFTY', 'OPTION', new Date(Date.now() + 3 * 86_400_000))[0];
    const index = (strike: number, on = expiry) => ({
      underlying: 'NIFTY', status: 'SQUEEZE_CONFIRMED', reason: 'Writer Squeeze Breakout', live: true,
      candidate: { strike, optionType: 'CE', expiry: on, ltp: 100, lotSize: 65 },
    });
    let zth = [index(25300)];
    const breakout = [{
      underlying: 'NIFTY', expiry, lotSize: 65, live: true, barTime: '2026-12-31T09:50:00+05:30', signals: { orb: { side: 'CE', tier: 'A' }, range: null },
      legs: { CE: [{ strike: 25300, optionType: 'CE', ltp: 100, stopLoss: 85, target: 130 }], PE: [] },
    }];
    let premium = 100;
    const refusals = { record: jest.fn() };
    const bot = new PaperTradingService(
      accountModel as never,
      orderModel as never,
      ledgerModel as never,
      { getQuote: async (symbol: string) => ({ symbol, price: 25300, asOf: new Date(), source: 'TEST', label: 'DEVELOPMENT' }) } as never,
      { getSettings: jest.fn().mockResolvedValue({ dailyLossLimit: 50000, maxOpenPositions: 10 }) } as never,
      undefined,
      { scanZth: async () => ({ indices: zth }), scanComeBack: async () => ({ indices: breakout }) } as never,
      undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined,
      refusals as never,
    );
    jest.spyOn(bot as never, 'assertMarketOpen').mockImplementation((() => undefined) as never);
    jest.spyOn(bot as never, 'quote').mockImplementation((async () => ({ price: premium, asOf: new Date(), source: 'TEST' })) as never);
    const gates = () => refusals.record.mock.calls.map(([, refusal]) => `${refusal.desk} ${refusal.gate}`);
    const sweep = async (run: () => Promise<void>) => {
      refusals.record.mockClear();
      await run();
      return gates();
    };
    const zthSweep = () => bot.sweepIndexDesk(true);
    const account = await bot.createAccount(userId, 'Noted', 500000);
    const set = (settings: Record<string, unknown>) => bot.setIndexDesk(userId, account.id, { mode: 'AUTO', amountPerTrade: 14000, maxTradesPerDay: 5, ...settings });

    await set({ amountPerTrade: 1000 });
    expect(await sweep(zthSweep)).toEqual(['ZTH BUDGET']);
    await set({ capitalCap: 1000 });
    expect(await sweep(zthSweep)).toEqual(['ZTH CAPITAL_CAP']);
    zth = [index(25300, '2026-12-31')];
    await set({ capitalCap: 0, expiryDayTrades: false });
    expect(await sweep(zthSweep)).toEqual(['ZTH EXPIRY_OFF']);

    // A trade sold at a loss stops the desk once the loss reaches its limit.
    zth = [index(25300)];
    await set({ expiryDayTrades: true });
    expect(await sweep(zthSweep)).toEqual([]);
    premium = 50;
    for (const p of (await bot.listPositions(userId, account.id)).filter((x) => x.quantity > 0)) await bot.closePosition(userId, account.id, p.symbol, 'noted-zth-000');
    premium = 100;
    zth = [index(25350)];
    await set({ maxTradesPerDay: 1 });
    expect(await sweep(zthSweep)).toEqual(['ZTH DAILY_LIMIT']);
    await set({ lossStop: 1000 });
    expect(await sweep(zthSweep)).toEqual(['ZTH LOSS_STOP']);
    await set({ mode: 'MANUAL' });

    const short = await bot.createAccount(userId, 'Noted short', 1000);
    await bot.setIndexDesk(userId, short.id, { mode: 'AUTO', amountPerTrade: 14000 });
    expect(await sweep(zthSweep)).toEqual(['ZTH ORDER_REFUSED']);
    await bot.setIndexDesk(userId, short.id, { mode: 'MANUAL' });

    await bot.setComeBackDesk(userId, account.id, { mode: 'AUTO', budget: 30000, maxSignalsPerDay: 5 });
    expect(await sweep(() => bot.sweepComeBackDesk(true))).toEqual([]);
    premium = 50;
    for (const p of (await bot.listPositions(userId, account.id)).filter((x) => x.quantity > 0)) await bot.closePosition(userId, account.id, p.symbol, 'noted-cb-000');
    premium = 100;
    await bot.setComeBackDesk(userId, account.id, { dailyLossLimit: 1000, maxSignalsPerDay: 5 });
    (breakout[0].signals as { orb: unknown; range: unknown }).orb = null;
    (breakout[0].signals as { orb: unknown; range: unknown }).range = { side: 'CE' };
    expect(await sweep(() => bot.sweepComeBackDesk(true))).toEqual(['COMEBACK LOSS_STOP']);
    jest.useRealTimers();
  });

  it('refuses auto buys when auto-trade is stopped or its capital cap would be passed', async () => {
    const limits = { dailyLossLimit: 3000, maxOpenPositions: 5, autoPaused: true, autoCapital: 0 };
    const bot = new PaperTradingService(
      accountModel as never,
      orderModel as never,
      ledgerModel as never,
      { getQuote: async (symbol: string) => ({ symbol, price: 1000, asOf: new Date(), source: 'TEST', label: 'DEVELOPMENT' }) } as never,
      { getSettings: jest.fn(async () => limits) } as never,
    );
    jest.spyOn(bot as never, 'assertMarketOpen').mockImplementation((() => undefined) as never);
    const account = await bot.createAccount(userId, 'Capped', 100000);
    const autoBuy = (symbol: string) =>
      (bot as any).autoBuy(userId, {
        accountId: account.id, symbol, side: SetupDirection.BUY, orderType: 'MARKET',
        quantity: 3, requestedPrice: 1000, clientOrderId: `auto-cap-${symbol}`,
      });

    await expect(autoBuy('RELIANCE')).rejects.toThrow('stopped');

    Object.assign(limits, { autoPaused: false, autoCapital: 5000 });
    // A manual holding does not use up the auto cap.
    await bot.submitOrder(userId, { accountId: account.id, symbol: 'INFY', side: SetupDirection.BUY, orderType: 'MARKET', quantity: 4, requestedPrice: 1000, clientOrderId: 'manual-cap-1' });
    await autoBuy('RELIANCE');
    await expect(autoBuy('TCS')).rejects.toThrow('capital cap');
    expect(await orderModel.countDocuments({ symbol: 'TCS' })).toBe(0);

    // A buy approved later is held to the same cap.
    const doc = { userId, status: 'PENDING', createdAt: new Date(), save: jest.fn(), request: { accountId: account.id, symbol: 'WIPRO', side: SetupDirection.BUY, orderType: 'MARKET', quantity: 3, requestedPrice: 1000, clientOrderId: 'auto-cap-WIPRO' } };
    Object.assign(bot, { proposals: { findById: async () => doc } });
    await expect(bot.decideProposal(userId, new Types.ObjectId().toString(), true)).rejects.toThrow('capital cap');
    expect(doc.status).toBe('PENDING');
  });

  it('stops auto buying once the day has had its limit of auto trades', async () => {
    const limits = { dailyLossLimit: 3000, maxOpenPositions: 10, maxAutoTradesPerDay: 2 };
    const bot = new PaperTradingService(
      accountModel as never,
      orderModel as never,
      ledgerModel as never,
      { getQuote: async (symbol: string) => ({ symbol, price: 1000, asOf: new Date(), source: 'TEST', label: 'DEVELOPMENT' }) } as never,
      { getSettings: jest.fn(async () => limits) } as never,
    );
    jest.spyOn(bot as never, 'assertMarketOpen').mockImplementation((() => undefined) as never);
    const account = await bot.createAccount(userId, 'Daily cap', 100000);
    const request = (symbol: string, clientOrderId: string) => ({
      accountId: account.id, symbol, side: SetupDirection.BUY, orderType: 'MARKET', quantity: 1, requestedPrice: 1000, clientOrderId,
    });
    const autoBuy = (symbol: string) => (bot as any).autoBuy(userId, request(symbol, `auto-day-${symbol}`));

    // Manual buys do not count towards the auto-trade limit.
    await bot.submitOrder(userId, request('INFY', 'manual-day-1') as never);
    await autoBuy('RELIANCE');
    await autoBuy('TCS');
    await expect(autoBuy('WIPRO')).rejects.toThrow('auto trades for today');
    expect(await orderModel.countDocuments({ symbol: 'WIPRO' })).toBe(0);

    // A buy approved later is held to the same limit.
    const doc = { userId, status: 'PENDING', createdAt: new Date(), save: jest.fn(), request: request('SBIN', 'auto-day-SBIN') };
    Object.assign(bot, { proposals: { findById: async () => doc } });
    await expect(bot.decideProposal(userId, new Types.ObjectId().toString(), true)).rejects.toThrow('auto trades for today');

    // What the screen shows is counted the same way the limits are.
    expect(await bot.getLimitUse(userId, account.id)).toEqual({ autoTrades: 2, openPositions: 3, realisedLoss: 0 });
    await bot.closePosition(userId, account.id, 'INFY', 'close-day-1');
    const after = await bot.getLimitUse(userId, account.id);
    expect(after.openPositions).toBe(2);
    expect(after.realisedLoss).toBeGreaterThan(0);

    limits.maxAutoTradesPerDay = 0;
    Object.assign(bot, { proposals: undefined });
    await autoBuy('WIPRO');
    expect(await orderModel.countDocuments({ symbol: 'WIPRO' })).toBe(1);
  });

  it('adds virtual funds without counting them as profit, and the ledger still reconciles', async () => {
    const account = await newAccount(100000);
    await buy(account.id, 'funds-1');
    const before = await service.getAccount(userId, account.id);

    const after = await service.addFunds(userId, account.id, 50000);

    expect(after.cashBalance).toBeCloseTo(before.cashBalance + 50000, 2);
    expect(after.initialBalance).toBe(150000);
    expect(after.realizedPnl).toBe(before.realizedPnl);
    expect((await service.reconcile(userId, account.id)).balanced).toBe(true);
    await expect(service.addFunds('6b35c6f4d43eff7b83a699c7', account.id, 1000)).rejects.toThrow('Access denied');
  });

  it('names a pasted tip as the source of the trade it opened', async () => {
    const account = await newAccount(100000);
    await buy(account.id, 'tip-RELIANCE-1');
    await service.closePosition(userId, account.id, 'RELIANCE', 'close-tip-1');

    const report = await service.getPerformance(userId, account.id);

    expect(report.byStrategy.map((g) => g.key)).toEqual(['Pasted tip']);
  });

  it('tells where each order came from', async () => {
    const account = await newAccount(100000);
    await buy(account.id, 'tip-RELIANCE-2');
    await service.closePosition(userId, account.id, 'RELIANCE', 'close-tip-2');

    const orders = await service.listOrders(userId, account.id);

    expect(orders.map((o) => [o.side, o.source]).sort()).toEqual([['BUY', 'Pasted tip'], ['SELL', 'Manual']]);
  });

  it('names a buy from the index option desk as AI - ZTH', async () => {
    const account = await newAccount(100000);
    await buy(account.id, 'zth-RELIANCE-1');
    await service.closePosition(userId, account.id, 'RELIANCE', 'close-zth-1');

    expect((await service.getPerformance(userId, account.id)).byStrategy.map((g) => g.key)).toEqual(['AI - ZTH']);
    expect((await service.listOrders(userId, account.id)).find((o) => o.side === 'BUY')?.source).toBe('AI - ZTH');
  });

  it('names buys from the breakout desk by the strategy used', async () => {
    // The desk takes no buys after 15:15 IST, so only the date is faked; the database keeps real timers.
    jest.useFakeTimers({
      now: new Date('2026-12-31T10:00:00+05:30'),
      doNotFake: ['hrtime', 'nextTick', 'performance', 'queueMicrotask', 'setImmediate', 'clearImmediate', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'],
    });
    const account = await newAccount(100000);
    await buy(account.id, 'cb-orb-RELIANCE-1');
    await service.closePosition(userId, account.id, 'RELIANCE', 'close-cb-1');
    await buy(account.id, 'cb-range-RELIANCE-2');
    await service.closePosition(userId, account.id, 'RELIANCE', 'close-cb-2');
    await buy(account.id, 'cb-manual-RELIANCE-3');

    expect((await service.getPerformance(userId, account.id)).byStrategy.map((g) => g.key).sort()).toEqual(['ComeBack ORB', 'ComeBack Range']);
    const sources = (await service.listOrders(userId, account.id)).filter((o) => o.side === 'BUY').map((o) => o.source);
    expect(sources.sort()).toEqual(['ComeBack', 'ComeBack ORB', 'ComeBack Range']);
    jest.useRealTimers();
  });

  it('names a long-term buy as AI - Wealth', async () => {
    const account = await newAccount(100000);
    await buy(account.id, 'wealth-RELIANCE-1');

    expect((await service.listOrders(userId, account.id))[0].source).toBe('AI - Wealth');
  });
});
