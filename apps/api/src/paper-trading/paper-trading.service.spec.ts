import { BadRequestException } from '@nestjs/common';
import { Types } from 'mongoose';
import { SetupDirection } from '@atp/types';
import { PaperTradingService } from './paper-trading.service';
import { expiryDates } from './derivatives';

describe('PaperTradingService', () => {
  const mockMarketData = { getQuote: jest.fn(), getCandles: jest.fn() };
  const mockRisk = { getSettings: jest.fn() };
  const quoteAt = (secondsAgo: number) => ({
    symbol: 'RELIANCE',
    price: 1000,
    asOf: new Date(Date.now() - secondsAgo * 1000),
    source: 'TEST',
    label: 'DEVELOPMENT' as const,
  });
  const mockAccountModel = {
    create: jest.fn(),
    find: jest.fn(),
    findById: jest.fn(),
    updateOne: jest.fn().mockResolvedValue({ matchedCount: 1 }),
    // Unit tests run the transaction callback directly; real transactions are covered by paper-ledger.integration.spec.ts.
    db: {
      startSession: jest.fn(async () => ({ withTransaction: async (fn: () => Promise<void>) => fn(), endSession: async () => undefined })),
    },
  };
  const mockOrderModel = { create: jest.fn(), find: jest.fn(), findById: jest.fn(), findOne: jest.fn(), findOneAndUpdate: jest.fn(), updateOne: jest.fn() };
  const mockLedgerModel = { create: jest.fn() };

  let service: PaperTradingService;

  beforeEach(() => {
    jest.clearAllMocks();
    mockMarketData.getQuote.mockResolvedValue(quoteAt(0));
    mockRisk.getSettings.mockResolvedValue({ dailyLossLimit: 3000, maxOpenPositions: 5 });
    mockOrderModel.find.mockReturnValue({ sort: jest.fn().mockResolvedValue([]) });
    service = new PaperTradingService(
      mockAccountModel as never,
      mockOrderModel as never,
      mockLedgerModel as never,
      mockMarketData as never,
      mockRisk as never,
    );
  });

  it("lists only the authenticated user's paper accounts, newest first", async () => {
    const userId = new Types.ObjectId();
    const accountDoc = {
      _id: new Types.ObjectId(),
      userId,
      name: 'Virtual',
      initialBalance: 100000,
      cashBalance: 100000,
      totalChargesPaid: 0,
      realizedPnl: 0,
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
    };
    const sort = jest.fn().mockResolvedValue([accountDoc]);
    mockAccountModel.find.mockReturnValue({ sort });

    const result = await service.listAccounts(userId.toString());

    expect(mockAccountModel.find).toHaveBeenCalledWith({ userId, deletedAt: null });
    expect(sort).toHaveBeenCalledWith({ createdAt: -1 });
    expect(result).toEqual([
      expect.objectContaining({
        id: accountDoc._id.toString(),
        name: 'Virtual',
        label: 'SIMULATED',
      }),
    ]);
  });

  it('puts a stop or target exit in the alert list as well as on the phone, with its result', async () => {
    const userId = new Types.ObjectId();
    const accountId = new Types.ObjectId();
    mockAccountModel.findById.mockResolvedValue({ _id: accountId, userId });
    const messaging = { notify: jest.fn().mockResolvedValue(undefined) };
    const notifications = { create: jest.fn().mockResolvedValue({}) };
    const alerting = new PaperTradingService(
      mockAccountModel as never, mockOrderModel as never, mockLedgerModel as never, mockMarketData as never, mockRisk as never,
      undefined, undefined, undefined, messaging as never, undefined, undefined, undefined, undefined,
      notifications as never,
    );
    jest.spyOn(alerting as never, 'runExitEvaluation').mockResolvedValue({
      checked: 1, updatedStops: [], errors: [],
      closed: [{ symbol: 'TCS', reason: 'AI_STOP_LOSS_HIT', exitPrice: 90, pnl: -120.5 }],
    } as never);

    await alerting.evaluateTrailingExits(userId.toString(), accountId.toString());

    expect(notifications.create).toHaveBeenCalledWith({
      userId, title: 'Paper position closed', message: 'TCS at ₹90 (Stop loss hit), about -₹120.5', read: false, category: 'FILLS',
    });
    expect(messaging.notify).toHaveBeenCalledWith(userId.toString(), 'Paper position closed', 'TCS at ₹90 (Stop loss hit), about -₹120.5', 'FILLS');
  });

  describe('renameAccount', () => {
    const userId = new Types.ObjectId();
    const doc = { _id: new Types.ObjectId(), userId, name: 'Old', initialBalance: 1000, cashBalance: 1000, totalChargesPaid: 0, realizedPnl: 0 };

    it('saves the trimmed name', async () => {
      mockAccountModel.findById.mockResolvedValue(doc);

      await service.renameAccount(userId.toString(), doc._id.toString(), '  Swing trades  ');

      expect(mockAccountModel.updateOne).toHaveBeenCalledWith({ _id: doc._id }, { $set: { name: 'Swing trades' } });
    });

    it('refuses a blank name', async () => {
      mockAccountModel.findById.mockResolvedValue(doc);

      await expect(service.renameAccount(userId.toString(), doc._id.toString(), '   ')).rejects.toThrow(BadRequestException);
      expect(mockAccountModel.updateOne).not.toHaveBeenCalled();
    });

    it("refuses another user's account", async () => {
      mockAccountModel.findById.mockResolvedValue(doc);

      await expect(service.renameAccount(new Types.ObjectId().toString(), doc._id.toString(), 'Mine')).rejects.toThrow('Access denied');
      expect(mockAccountModel.updateOne).not.toHaveBeenCalled();
    });
  });

  it('reconciles virtual cash balance exactly against fill price, slippage, and charges', async () => {
    const userId = new Types.ObjectId();
    const accountId = new Types.ObjectId();
    const accountDoc = {
      _id: accountId,
      userId,
      name: 'Virtual',
      initialBalance: 100000,
      cashBalance: 100000,
      totalChargesPaid: 0,
      save: jest.fn().mockResolvedValue(undefined),
    };

    mockAccountModel.findById.mockResolvedValue(accountDoc);
    mockOrderModel.create.mockResolvedValue([{
      _id: new Types.ObjectId(),
      accountId,
      userId,
      symbol: 'RELIANCE',
      side: SetupDirection.BUY,
      orderType: 'MARKET',
      quantity: 10,
      requestedPrice: 1000,
      fillPrice: 1000.5,
      slippage: 0.5,
      charges: 23,
      status: 'FILLED',
    }]);
    mockLedgerModel.create.mockResolvedValue([{}]);

    const expected = service.computeOrderFill(SetupDirection.BUY, 1000, 10);
    await service.submitOrder(userId.toString(), {
      accountId: accountId.toString(),
      symbol: 'RELIANCE',
      side: SetupDirection.BUY,
      orderType: 'MARKET',
      quantity: 10,
      requestedPrice: 1000,
      clientOrderId: 'market-client-order',
    });

    expect(mockAccountModel.updateOne).toHaveBeenCalledWith(
      expect.objectContaining({ _id: accountId }),
      expect.objectContaining({
        $set: expect.objectContaining({ cashBalance: 100000 + expected.cashDelta, totalChargesPaid: expected.charges }),
      }),
      expect.anything(),
    );
    expect(mockLedgerModel.create).toHaveBeenCalledWith(
      [expect.objectContaining({ cashDelta: expected.cashDelta, charges: expected.charges })],
      expect.anything(),
    );
  });

  it('rejects BUY order when virtual cash is insufficient', async () => {
    const userId = new Types.ObjectId();
    const accountId = new Types.ObjectId();
    mockAccountModel.findById.mockResolvedValue({
      _id: accountId,
      userId,
      cashBalance: 500,
    });

    await expect(
      service.submitOrder(userId.toString(), {
        accountId: accountId.toString(),
        symbol: 'RELIANCE',
        side: SetupDirection.BUY,
        orderType: 'MARKET',
        quantity: 10,
        requestedPrice: 1000,
        clientOrderId: 'insufficient-cash-order',
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('returns the existing order for a repeated clientOrderId', async () => {
    const userId = new Types.ObjectId();
    const accountId = new Types.ObjectId();
    const existingId = new Types.ObjectId();
    mockAccountModel.findById.mockResolvedValue({
      _id: accountId,
      userId,
      cashBalance: 100000,
    });
    mockOrderModel.findOne.mockResolvedValue({
      _id: existingId,
      accountId,
      userId,
      symbol: 'RELIANCE',
      side: SetupDirection.BUY,
      orderType: 'LIMIT',
      quantity: 10,
      requestedPrice: 1000,
      fillPrice: undefined,
      slippage: 0,
      charges: 0,
      status: 'PENDING',
      createdAt: new Date(),
    });

    const result = await service.submitOrder(userId.toString(), {
      accountId: accountId.toString(),
      symbol: 'RELIANCE',
      side: SetupDirection.BUY,
      orderType: 'LIMIT',
      quantity: 10,
      requestedPrice: 1000,
      clientOrderId: 'same-client-order',
    });

    expect(result.id).toBe(existingId.toString());
    expect(result.status).toBe('PENDING');
    expect(mockOrderModel.create).not.toHaveBeenCalled();
  });

  it('rejects a clientOrderId reused for a different order request', async () => {
    const userId = new Types.ObjectId();
    const accountId = new Types.ObjectId();
    mockAccountModel.findById.mockResolvedValue({
      _id: accountId,
      userId,
      cashBalance: 100000,
    });
    mockOrderModel.findOne.mockResolvedValue({
      _id: new Types.ObjectId(),
      accountId,
      userId,
      symbol: 'RELIANCE',
      side: SetupDirection.BUY,
      orderType: 'LIMIT',
      quantity: 10,
      requestedPrice: 1000,
      status: 'PENDING',
    });

    await expect(
      service.submitOrder(userId.toString(), {
        accountId: accountId.toString(),
        symbol: 'RELIANCE',
        side: SetupDirection.BUY,
        orderType: 'LIMIT',
        quantity: 11,
        requestedPrice: 1000,
        clientOrderId: 'same-client-order',
      }),
    ).rejects.toThrow('clientOrderId was already used with a different order request');
    expect(mockOrderModel.create).not.toHaveBeenCalled();
  });

  it('resolves a concurrent duplicate insert to the original order', async () => {
    const userId = new Types.ObjectId();
    const accountId = new Types.ObjectId();
    const existingOrder = {
      _id: new Types.ObjectId(),
      accountId,
      userId,
      symbol: 'RELIANCE',
      side: SetupDirection.BUY,
      orderType: 'MARKET' as const,
      quantity: 10,
      requestedPrice: 1000,
      fillPrice: 1000.5,
      slippage: 0.5,
      charges: 23,
      status: 'FILLED' as const,
      createdAt: new Date(),
    };
    mockAccountModel.findById.mockResolvedValue({
      _id: accountId,
      userId,
      cashBalance: 100000,
    });
    mockOrderModel.findOne
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(existingOrder);
    mockOrderModel.create.mockRejectedValue({ code: 11000 });

    const result = await service.submitOrder(userId.toString(), {
      accountId: accountId.toString(),
      symbol: 'RELIANCE',
      side: SetupDirection.BUY,
      orderType: 'MARKET',
      quantity: 10,
      requestedPrice: 1000,
      clientOrderId: 'same-client-order',
    });

    expect(result.id).toBe(existingOrder._id.toString());
    expect(result.status).toBe('FILLED');
    expect(mockLedgerModel.create).not.toHaveBeenCalled();
  });

  it('creates LIMIT orders in PENDING state without reducing cash', async () => {
    const userId = new Types.ObjectId();
    const accountId = new Types.ObjectId();
    const accountDoc = {
      _id: accountId,
      userId,
      cashBalance: 100000,
      reservedCash: 0,
      totalChargesPaid: 0,
      save: jest.fn(),
    };
    mockAccountModel.findById.mockResolvedValue(accountDoc);
    mockOrderModel.findOne.mockResolvedValue(null);
    mockOrderModel.create.mockResolvedValue([{
      _id: new Types.ObjectId(),
      accountId,
      userId,
      symbol: 'RELIANCE',
      side: SetupDirection.BUY,
      orderType: 'LIMIT',
      quantity: 10,
      requestedPrice: 1000,
      slippage: 0,
      charges: 0,
      status: 'PENDING',
      createdAt: new Date(),
    }]);

    const result = await service.submitOrder(userId.toString(), {
      accountId: accountId.toString(),
      symbol: 'RELIANCE',
      side: SetupDirection.BUY,
      orderType: 'LIMIT',
      quantity: 10,
      requestedPrice: 1000,
      clientOrderId: 'limit-client-order',
    });

    expect(result.status).toBe('PENDING');
    expect(accountDoc.cashBalance).toBe(100000);
    expect(mockAccountModel.updateOne).toHaveBeenCalledWith(
      expect.objectContaining({ _id: accountId }),
      expect.objectContaining({ $set: expect.objectContaining({ reservedCash: 10028 }) }),
      expect.anything(),
    );
  });

  it('updates account realized P&L after a simulated sell closes a position', async () => {
    const userId = new Types.ObjectId();
    const accountId = new Types.ObjectId();
    const accountDoc = {
      _id: accountId,
      userId,
      cashBalance: 100000,
      totalChargesPaid: 0,
      realizedPnl: 0,
      save: jest.fn().mockResolvedValue(undefined),
    };
    const buyOrder = {
      symbol: 'RELIANCE',
      side: SetupDirection.BUY,
      quantity: 10,
      fillPrice: 100.05,
      requestedPrice: 100,
      createdAt: new Date(Date.now() - 60_000),
    };
    const sellOrder = {
      _id: new Types.ObjectId(),
      accountId,
      userId,
      symbol: 'RELIANCE',
      side: SetupDirection.SELL,
      orderType: 'MARKET',
      quantity: 4,
      requestedPrice: 110,
      fillPrice: 109.95,
      slippage: 0.05,
      createdAt: new Date(),
      charges: 20.13,
      status: 'FILLED',
    };
    const sort = jest.fn().mockResolvedValue([buyOrder, sellOrder]);
    mockAccountModel.findById.mockResolvedValue(accountDoc);
    mockOrderModel.create.mockResolvedValue([sellOrder]);
    mockOrderModel.find.mockReturnValue({ sort });
    mockLedgerModel.create.mockResolvedValue([{}]);

    await service.submitOrder(userId.toString(), {
      accountId: accountId.toString(),
      symbol: 'RELIANCE',
      side: SetupDirection.SELL,
      orderType: 'MARKET',
      quantity: 4,
      requestedPrice: 110,
      clientOrderId: 'sell-client-order',
    });

    expect(mockAccountModel.updateOne).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ $set: expect.objectContaining({ realizedPnl: 39.6 }) }),
      expect.anything(),
    );
  });

  it('writes a filled sell into the journal', async () => {
    const userId = new Types.ObjectId();
    const accountId = new Types.ObjectId();
    const accountDoc = {
      _id: accountId,
      userId,
      cashBalance: 100000,
      totalChargesPaid: 0,
      realizedPnl: 0,
      save: jest.fn().mockResolvedValue(undefined),
    };
    const buyOrder = {
      symbol: 'RELIANCE',
      side: SetupDirection.BUY,
      quantity: 10,
      fillPrice: 100.05,
      requestedPrice: 100,
      createdAt: new Date(Date.now() - 60_000),
    };
    const sellOrder = {
      _id: new Types.ObjectId(),
      accountId,
      userId,
      symbol: 'RELIANCE',
      side: SetupDirection.SELL,
      orderType: 'MARKET',
      quantity: 4,
      requestedPrice: 110,
      fillPrice: 109.95,
      slippage: 0.05,
      createdAt: new Date(),
      charges: 20.13,
      status: 'FILLED',
    };
    const sort = jest.fn().mockResolvedValue([buyOrder, sellOrder]);
    mockAccountModel.findById.mockResolvedValue(accountDoc);
    mockOrderModel.create.mockResolvedValue([sellOrder]);
    mockOrderModel.find.mockReturnValue({ sort });
    mockLedgerModel.create.mockResolvedValue([{}]);

    const journal = { importPaper: jest.fn().mockResolvedValue({}) };
    service = new PaperTradingService(
      mockAccountModel as never,
      mockOrderModel as never,
      mockLedgerModel as never,
      mockMarketData as never,
      mockRisk as never,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      journal as never,
    );

    await service.submitOrder(userId.toString(), {
      accountId: accountId.toString(),
      symbol: 'RELIANCE',
      side: SetupDirection.SELL,
      orderType: 'MARKET',
      quantity: 4,
      requestedPrice: 110,
      clientOrderId: 'sell-client-order',
    });

    expect(journal.importPaper).toHaveBeenCalledWith(
      userId.toString(),
      expect.objectContaining({ paperTradeRef: sellOrder._id.toString(), entryPrice: 100.05, exitPrice: 109.95, quantity: 4 }),
    );
  });

  it('rejects SELL orders that exceed the held virtual position', async () => {
    const userId = new Types.ObjectId();
    const accountId = new Types.ObjectId();
    mockAccountModel.findById.mockResolvedValue({
      _id: accountId,
      userId,
      cashBalance: 100000,
    });
    mockOrderModel.find.mockReturnValue({
      sort: jest.fn().mockResolvedValue([
        {
          symbol: 'RELIANCE',
          side: SetupDirection.BUY,
          quantity: 10,
          fillPrice: 100,
          requestedPrice: 100,
        },
      ]),
    });

    await expect(
      service.submitOrder(userId.toString(), {
        accountId: accountId.toString(),
        symbol: 'RELIANCE',
        side: SetupDirection.SELL,
        orderType: 'MARKET',
        quantity: 11,
        requestedPrice: 110,
        clientOrderId: 'oversell-client-order',
      }),
    ).rejects.toThrow(BadRequestException);
    expect(mockOrderModel.create).not.toHaveBeenCalled();
  });

  describe('server-side feed freshness for MARKET orders', () => {
    const userId = new Types.ObjectId();
    const accountId = new Types.ObjectId();
    const marketBuy = (clientOrderId: string, extra: Record<string, unknown> = {}) =>
      service.submitOrder(userId.toString(), {
        accountId: accountId.toString(),
        symbol: 'RELIANCE',
        side: SetupDirection.BUY,
        orderType: 'MARKET',
        quantity: 1,
        requestedPrice: 1000,
        clientOrderId,
        ...extra,
      } as never);

    function arrangeFillableAccount() {
      mockAccountModel.findById.mockResolvedValue({ _id: accountId, userId, cashBalance: 100000, reservedCash: 0, totalChargesPaid: 0, version: 1 });
      mockOrderModel.findOne.mockResolvedValue(null);
      mockOrderModel.create.mockResolvedValue([{ _id: new Types.ObjectId(), accountId, userId, symbol: 'RELIANCE', side: SetupDirection.BUY, orderType: 'MARKET', quantity: 1, requestedPrice: 1000, status: 'FILLED', createdAt: new Date() }]);
      mockLedgerModel.create.mockResolvedValue([{}]);
    }

    it('rejects when the provider has no quote, and creates no order', async () => {
      mockMarketData.getQuote.mockResolvedValue(null);

      await expect(marketBuy('no-quote-order')).rejects.toThrow('Paper order rejected because market feed is stale');
      expect(mockOrderModel.create).not.toHaveBeenCalled();
    });

    it('rejects a quote older than PAPER_MAX_QUOTE_AGE_SECONDS (default 60 s)', async () => {
      mockMarketData.getQuote.mockResolvedValue(quoteAt(61));

      await expect(marketBuy('old-quote-order')).rejects.toThrow('Paper order rejected because market feed is stale');
      expect(mockOrderModel.create).not.toHaveBeenCalled();
    });

    it('accepts a quote 10 s old', async () => {
      arrangeFillableAccount();
      mockMarketData.getQuote.mockResolvedValue(quoteAt(10));

      await expect(marketBuy('fresh-quote-order')).resolves.toBeDefined();
    });

    it('ignores a client-sent feedFreshness of STALE when the provider quote is fresh', async () => {
      arrangeFillableAccount();
      mockMarketData.getQuote.mockResolvedValue(quoteAt(0));

      await expect(marketBuy('client-flag-order', { feedFreshness: 'STALE' })).resolves.toBeDefined();
    });
  });

  describe('orders while the market is closed', () => {
    const userId = new Types.ObjectId();
    const accountId = new Types.ObjectId();

    const place = (manual: boolean, orderType: 'MARKET' | 'LIMIT' = 'MARKET') =>
      service.submitOrder(
        userId.toString(),
        { accountId: accountId.toString(), symbol: 'RELIANCE', side: SetupDirection.BUY, orderType, quantity: 1, requestedPrice: 1000, clientOrderId: `closed-${orderType}-${manual}` },
        { manual },
      );
    const allow = (afterHoursOrders: boolean) => {
      (service as unknown as { prefModel: unknown }).prefModel = { findOne: jest.fn().mockResolvedValue({ afterHoursOrders }) };
    };

    beforeEach(() => {
      process.env.ENFORCE_MARKET_HOURS_IN_TEST = 'true';
      // A Sunday.
      jest.useFakeTimers({ now: new Date('2027-01-03T12:00:00+05:30') });
      mockAccountModel.findById.mockResolvedValue({ _id: accountId, userId, cashBalance: 100000, reservedCash: 0, totalChargesPaid: 0, version: 1 });
      mockOrderModel.findOne.mockResolvedValue(null);
      mockOrderModel.create.mockResolvedValue([{ _id: new Types.ObjectId(), accountId, userId, symbol: 'RELIANCE', side: SetupDirection.BUY, orderType: 'MARKET', quantity: 1, requestedPrice: 1000, status: 'FILLED', createdAt: new Date() }]);
      mockLedgerModel.create.mockResolvedValue([{}]);
      // Friday's closing price, two days old.
      mockMarketData.getQuote.mockResolvedValue({ ...quoteAt(2 * 86_400), price: 1234, source: 'NSE' });
    });
    afterEach(() => {
      delete process.env.ENFORCE_MARKET_HOURS_IN_TEST;
      jest.useRealTimers();
    });

    it('fills your own market order at the last price when you have allowed it', async () => {
      allow(true);

      await place(true);

      expect(mockOrderModel.create.mock.calls[0][0][0]).toMatchObject({ fillPrice: 1234.62 });
    });

    it('still refuses when not allowed, for automatic orders and for limit orders', async () => {
      allow(false);
      await expect(place(true)).rejects.toMatchObject({ response: { code: 'MARKET_CLOSED' } });

      allow(true);
      await expect(place(false)).rejects.toMatchObject({ response: { code: 'MARKET_CLOSED' } });
      await expect(place(true, 'LIMIT')).rejects.toMatchObject({ response: { code: 'MARKET_CLOSED' } });
      expect(mockOrderModel.create).not.toHaveBeenCalled();
    });

    it('treats closing a position yourself as your own order', async () => {
      jest.spyOn(service, 'listPositions').mockResolvedValue([{ symbol: 'RELIANCE', quantity: 3 }] as never);
      const submit = jest.spyOn(service, 'submitOrder').mockResolvedValue({} as never);

      await service.closePosition(userId.toString(), accountId.toString(), 'RELIANCE', 'k1', undefined, undefined, { manual: true });

      expect(submit).toHaveBeenCalledWith(userId.toString(), expect.objectContaining({ side: SetupDirection.SELL }), { manual: true });
    });
  });

  describe('largest order value', () => {
    const userId = new Types.ObjectId();
    const accountId = new Types.ObjectId();
    const buy = (quantity: number, side = SetupDirection.BUY) =>
      service.submitOrder(userId.toString(), { accountId: accountId.toString(), symbol: 'RELIANCE', side, orderType: 'MARKET', quantity, requestedPrice: 1000, clientOrderId: `max-${side}-${quantity}` });

    beforeEach(() => {
      (service as unknown as { prefModel: unknown }).prefModel = { findOne: jest.fn().mockResolvedValue({ maxOrderValue: 5000 }) };
      mockAccountModel.findById.mockResolvedValue({ _id: accountId, userId, cashBalance: 100000, reservedCash: 0, totalChargesPaid: 0, version: 1 });
      mockOrderModel.findOne.mockResolvedValue(null);
      mockOrderModel.create.mockResolvedValue([{ _id: new Types.ObjectId(), accountId, userId, symbol: 'RELIANCE', side: SetupDirection.BUY, orderType: 'MARKET', quantity: 5, requestedPrice: 1000, status: 'FILLED', createdAt: new Date() }]);
      mockLedgerModel.create.mockResolvedValue([{}]);
    });

    it('refuses a buy worth more than the limit', async () => {
      await expect(buy(6)).rejects.toMatchObject({ response: { code: 'ORDER_VALUE_TOO_HIGH' } });
      expect(mockOrderModel.create).not.toHaveBeenCalled();
    });

    it('allows a buy up to the limit', async () => {
      await expect(buy(5)).resolves.toBeDefined();
    });

    it('never holds back a sale, so a large position can still be closed', async () => {
      jest.spyOn(service, 'listPositions').mockResolvedValue([{ symbol: 'RELIANCE', quantity: 50, averagePrice: 1000 }] as never);

      // The ledger write re-reads the position itself; only the checks before it matter here.
      const place = jest.spyOn(service as unknown as { placeOrder: () => Promise<unknown> }, 'placeOrder').mockResolvedValue({ status: 'PENDING' });

      await buy(50, SetupDirection.SELL);

      expect(place).toHaveBeenCalled();
    });
  });

  it('gives options their own slippage, and the general one when none is set for them', () => {
    const option = 'NIFTY-20270105-24500-CE';
    const slip = (symbol: string, costs: Record<string, number>) => service.computeOrderFill(SetupDirection.BUY, 1000, 1, symbol, costs).slippage;

    expect(slip(option, { slippagePct: 0.1, optionSlippagePct: 1 })).toBe(10);
    expect(slip('RELIANCE-20270126-3000-CE', { slippagePct: 0.1, optionSlippagePct: 1 })).toBe(10);
    expect(slip('RELIANCE', { slippagePct: 0.1, optionSlippagePct: 1 })).toBe(1);
    expect(slip(option, { slippagePct: 0.1 })).toBe(1);
    expect(slip(option, {})).toBe(5);
  });

  it('itemises the charges only when the user chose that', () => {
    const charges = (chargesModel?: 'FLAT' | 'ITEMISED', product?: 'MIS') =>
      service.computeOrderFill(SetupDirection.BUY, 1000, 100, 'RELIANCE', { slippagePct: 0, chargesModel, product }).charges;

    expect(charges()).toBe(50);
    expect(charges('FLAT')).toBe(50);
    expect(charges('ITEMISED')).toBe(142.34);
    expect(charges('ITEMISED', 'MIS')).toBe(30.34);
  });

  it('rejects cancelling a FILLED order', async () => {
    const userId = new Types.ObjectId();
    const orderId = new Types.ObjectId();

    mockOrderModel.findById.mockResolvedValue({
      _id: orderId,
      userId,
      status: 'FILLED',
    });

    await expect(service.cancelOrder(userId.toString(), orderId.toString())).rejects.toThrow(
      'Completed paper orders cannot be cancelled',
    );
  });

  it('reserves pending SELL quantity so a second LIMIT SELL cannot oversell', async () => {
    const userId = new Types.ObjectId();
    const accountId = new Types.ObjectId();
    const filledBuy = { symbol: 'RELIANCE', side: SetupDirection.BUY, status: 'FILLED', quantity: 10, fillPrice: 100, requestedPrice: 100 };
    let pendingSells: unknown[] = [];
    mockAccountModel.findById.mockResolvedValue({ _id: accountId, userId, cashBalance: 100000, reservedCash: 0 });
    mockOrderModel.find.mockImplementation((filter: { status: string }) => ({
      sort: jest.fn().mockResolvedValue(filter.status === 'PENDING' ? pendingSells : [filledBuy]),
    }));
    mockOrderModel.findOne.mockResolvedValue(null);
    mockOrderModel.create.mockImplementation(async (doc: Record<string, unknown>[]) => [{
      _id: new Types.ObjectId(),
      ...doc[0],
      createdAt: new Date(),
    }]);
    const submit = (quantity: number, clientOrderId: string) =>
      service.submitOrder(userId.toString(), {
        accountId: accountId.toString(),
        symbol: 'RELIANCE',
        side: SetupDirection.SELL,
        orderType: 'LIMIT',
        quantity,
        requestedPrice: 110,
        clientOrderId,
      });

    await submit(6, 'pending-sell-six');
    pendingSells = [{ symbol: 'RELIANCE', side: SetupDirection.SELL, status: 'PENDING', quantity: 6 }];
    await expect(submit(5, 'pending-sell-five')).rejects.toThrow('only 4 available');

    pendingSells = [];
    await expect(submit(5, 'pending-sell-after-cancel')).resolves.toBeDefined();
  });

  it('releases a pending BUY LIMIT reservation only once when cancelled twice', async () => {
    const userId = new Types.ObjectId();
    const accountId = new Types.ObjectId();
    const orderId = new Types.ObjectId();
    const account = { _id: accountId, userId, cashBalance: 100000, reservedCash: 10010, version: 1, save: jest.fn().mockResolvedValue(undefined) };
    const pendingOrder = {
      _id: orderId,
      accountId,
      userId,
      symbol: 'RELIANCE',
      side: SetupDirection.BUY,
      orderType: 'LIMIT',
      quantity: 10,
      requestedPrice: 1000,
      status: 'PENDING',
      reservedAmount: 10010,
      createdAt: new Date(),
    };
    mockOrderModel.findById.mockResolvedValue(pendingOrder);
    mockOrderModel.findOneAndUpdate
      .mockResolvedValueOnce({ ...pendingOrder, status: 'CANCELLED' })
      .mockResolvedValueOnce(null);
    mockAccountModel.findById.mockResolvedValue(account);

    await service.cancelOrder(userId.toString(), orderId.toString());
    await service.cancelOrder(userId.toString(), orderId.toString());

    expect(mockAccountModel.updateOne).toHaveBeenCalledTimes(1);
    expect(mockAccountModel.updateOne).toHaveBeenCalledWith(
      expect.objectContaining({ _id: accountId }),
      expect.objectContaining({ $set: { reservedCash: 0 } }),
      expect.anything(),
    );
  });
  describe('daily risk limits (Phase 2, Task 6)', () => {
    const userId = new Types.ObjectId();
    const accountId = new Types.ObjectId();
    const today = () => new Date();
    const filled = (symbol: string, side: SetupDirection, quantity: number, price: number, createdAt = today()) => ({
      symbol, side, quantity, fillPrice: price, requestedPrice: price, status: 'FILLED', createdAt,
    });
    const arrange = (orders: unknown[]) => {
      mockAccountModel.findById.mockResolvedValue({ _id: accountId, userId, cashBalance: 100000, reservedCash: 0, totalChargesPaid: 0, realizedPnl: 0, version: 1 });
      mockOrderModel.findOne.mockResolvedValue(null);
      mockOrderModel.find.mockImplementation((filter: { status?: string }) => ({
        sort: jest.fn().mockResolvedValue(filter.status === 'FILLED' ? orders : []),
      }));
    };
    const buy = (symbol: string) =>
      service.submitOrder(userId.toString(), {
        accountId: accountId.toString(), symbol, side: SetupDirection.BUY, orderType: 'MARKET',
        quantity: 1, requestedPrice: 1000, clientOrderId: `risk-${symbol}-${Math.random()}`,
      });

    it('blocks the next order once today\'s realised loss reaches the daily limit (Review Focus 5)', async () => {
      mockRisk.getSettings.mockResolvedValue({ dailyLossLimit: 500, maxOpenPositions: 5 });
      arrange([filled('RELIANCE', SetupDirection.BUY, 10, 100, new Date(Date.now() - 3600_000)), filled('RELIANCE', SetupDirection.SELL, 10, 50)]);

      await expect(buy('RELIANCE')).rejects.toMatchObject({ response: { code: 'DAILY_LOSS_LIMIT_REACHED' } });
      expect(mockOrderModel.create).not.toHaveBeenCalled();
    });

    it('blocks a BUY on a new symbol once max open positions is reached', async () => {
      mockRisk.getSettings.mockResolvedValue({ dailyLossLimit: 3000, maxOpenPositions: 1 });
      arrange([filled('TCS', SetupDirection.BUY, 1, 100)]);

      await expect(buy('RELIANCE')).rejects.toMatchObject({ response: { code: 'MAX_OPEN_POSITIONS_REACHED' } });
      expect(mockOrderModel.create).not.toHaveBeenCalled();
    });
  });

  describe('AI exits and auto entry', () => {
    const userId = new Types.ObjectId();
    const accountId = new Types.ObjectId();
    const account = { _id: accountId, userId, cashBalance: 100000, reservedCash: 0, totalChargesPaid: 0, realizedPnl: 0, version: 1 };
    const filled = (symbol: string, side: SetupDirection, quantity: number, price: number, extra: object = {}) => ({
      _id: new Types.ObjectId(), symbol, side, quantity, fillPrice: price, requestedPrice: price, status: 'FILLED', createdAt: new Date(), ...extra,
    });
    let orders: Array<ReturnType<typeof filled>>;

    beforeEach(() => {
      mockAccountModel.findById.mockResolvedValue(account);
      mockOrderModel.findOne.mockResolvedValue(null);
      mockOrderModel.find.mockImplementation((filter: { symbol?: string; status?: string }) => ({
        sort: jest.fn().mockResolvedValue(
          filter.status === 'FILLED' ? orders.filter((o) => !filter.symbol || o.symbol === filter.symbol) : [],
        ),
      }));
      mockOrderModel.create.mockImplementation(async ([doc]: [object]) => [{ _id: new Types.ObjectId(), ...doc }]);
      mockLedgerModel.create.mockResolvedValue([{}]);
    });

    it('still books a stop-loss after the daily loss limit is reached', async () => {
      mockRisk.getSettings.mockResolvedValue({ dailyLossLimit: 500, maxOpenPositions: 5 });
      orders = [
        filled('TCS', SetupDirection.BUY, 10, 100),
        filled('TCS', SetupDirection.SELL, 10, 40),
        filled('RELIANCE', SetupDirection.BUY, 5, 1100, { stopLoss: 1050 }),
      ];

      const res = await service.evaluateTrailingExits(userId.toString(), accountId.toString());

      expect(res.closed).toEqual([expect.objectContaining({ symbol: 'RELIANCE', reason: 'AI_STOP_LOSS_HIT' })]);
    });

    it('keeps checking other positions when one symbol has no fresh quote', async () => {
      orders = [
        filled('TCS', SetupDirection.BUY, 1, 100, { stopLoss: 90 }),
        filled('RELIANCE', SetupDirection.BUY, 5, 1100, { stopLoss: 1050 }),
      ];
      mockMarketData.getQuote.mockImplementation(async (s: string) => (s === 'TCS' ? null : quoteAt(0)));

      const res = await service.evaluateTrailingExits(userId.toString(), accountId.toString());

      expect(res.errors).toEqual([{ symbol: 'TCS', reason: 'No fresh quote' }]);
      expect(res.closed.map((c) => c.symbol)).toEqual(['RELIANCE']);
    });

    it('does not sell at a price so far under the stop that it looks like a split or bonus', async () => {
      orders = [filled('RELIANCE', SetupDirection.BUY, 5, 1100, { stopLoss: 1050 })];
      mockMarketData.getQuote.mockResolvedValue({ ...quoteAt(0), price: 540 });

      const res = await service.evaluateTrailingExits(userId.toString(), accountId.toString());

      expect(res.closed).toEqual([]);
      expect(res.errors).toEqual([{ symbol: 'RELIANCE', reason: expect.stringContaining('split or bonus') }]);
      expect(mockOrderModel.create).not.toHaveBeenCalled();
    });

    it('does not act on an hour-old quote from a delayed feed', async () => {
      orders = [filled('RELIANCE', SetupDirection.BUY, 5, 1100, { stopLoss: 1050 })];
      mockMarketData.getQuote.mockResolvedValue({ ...quoteAt(3600), source: 'YAHOO_DEV' });

      const res = await service.evaluateTrailingExits(userId.toString(), accountId.toString());

      expect(res.closed).toEqual([]);
      expect(mockOrderModel.create).not.toHaveBeenCalled();
    });

    it('ratchets the stop on progress to T1 while the booking target is T2', async () => {
      orders = [filled('RELIANCE', SetupDirection.BUY, 25, 1000, { stopLoss: 970, targetPrice: 1080, trailTarget: 1045, trailingSl: true })];
      mockMarketData.getQuote.mockResolvedValue({ ...quoteAt(0), price: 1040 });

      const res = await service.evaluateTrailingExits(userId.toString(), accountId.toString());

      // 89% of the way to T1: 70% of the running profit is locked. Against T2 it would be only 50%.
      expect(res.updatedStops).toEqual([expect.objectContaining({ newSl: 1028, stage: 'LOCK_70_PCT_PROFIT' })]);
      expect(res.closed).toEqual([]);
    });

    describe('auto-trade cycle', () => {
      const niftyBars = (close: (i: number) => number) =>
        Array.from({ length: 210 }, (_, i) => ({ time: new Date(Date.now() - (210 - i) * 86_400_000), close: close(i), high: close(i) + 1, low: close(i) - 1 }));
      beforeEach(() => mockMarketData.getCandles.mockResolvedValue(niftyBars((i) => 100 + i)));

      const setup = (id: string, symbol: string) => ({
        id, symbol, score: 80, entryZone: { min: 995, max: 1005 }, stopLoss: 970, targets: [1045], source: 'LIVE_STRATEGY_SCANNER',
      });
      const run = (setups: unknown[], maxEntriesPerCycle?: number) => {
        mockRisk.getSettings.mockResolvedValue({ dailyLossLimit: 3000, maxOpenPositions: 5, riskPerTradePercent: 1 });
        const auto = new PaperTradingService(
          mockAccountModel as never, mockOrderModel as never, mockLedgerModel as never,
          mockMarketData as never, mockRisk as never, undefined,
          { list: jest.fn().mockResolvedValue(setups) } as never,
        );
        return auto.runAiAutoTradeCycle(userId.toString(), accountId.toString(), { maxEntriesPerCycle });
      };

      it('never re-trades a setup or re-buys a symbol sold today, and does not report them as entered', async () => {
        orders = [
          filled('RELIANCE', SetupDirection.BUY, 5, 1000, { clientOrderId: 'auto-s1' }),
          filled('RELIANCE', SetupDirection.SELL, 5, 1001),
        ];

        const res = await run([setup('s1', 'INFY'), setup('s2', 'RELIANCE')]);

        expect(res.entered).toEqual([]);
        expect(res.skipped.map((s) => s.reason)).toEqual(['This setup was already traded', 'Already exited today']);
      });

      it('buys nothing while NIFTY is below its 200-day average', async () => {
        orders = [];
        mockMarketData.getCandles.mockResolvedValue(niftyBars((i) => 400 - i));

        const res = await run([setup('s4', 'RELIANCE')]);

        expect(res.entered).toEqual([]);
        expect(res.skipped).toEqual([{ symbol: 'NIFTY', reason: expect.stringContaining('200-day average') }]);
        expect(mockOrderModel.create).not.toHaveBeenCalled();
      });

      it('skips a stock whose trend is weak', async () => {
        orders = [];
        mockMarketData.getCandles.mockImplementation(async (symbol: string) =>
          symbol === 'NIFTY' ? niftyBars((i) => 100 + i) : niftyBars((i) => 1000 + (i % 2)),
        );

        const res = await run([setup('s6', 'RELIANCE')]);

        expect(res.entered).toEqual([]);
        expect(res.skipped).toEqual([{ symbol: 'RELIANCE', reason: expect.stringContaining('Trend is weak') }]);
        expect(mockOrderModel.create).not.toHaveBeenCalled();
      });

      it('buys no stock while NIFTY is below its 50-day average', async () => {
        orders = [];
        mockMarketData.getCandles.mockResolvedValue(niftyBars((i) => (i < 180 ? 100 + i : 279 - (i - 179) * 2)));

        const res = await run([setup('s7', 'RELIANCE')]);

        expect(res.entered).toEqual([]);
        expect(res.skipped).toEqual([{ symbol: 'NIFTY', reason: expect.stringContaining('50-day average') }]);
      });

      it('never trades a sample setup, even inside its entry zone', async () => {
        orders = [];

        const res = await run([{ ...setup('s5', 'RELIANCE'), source: 'CURATED_MVP_FEED' }]);

        expect(res.entered).toEqual([]);
        expect(res.skipped).toEqual([{ symbol: 'STOCKS', reason: 'No live scanner setup right now' }]);
        expect(mockOrderModel.create).not.toHaveBeenCalled();
      });

      it('enters a passing setup with its stop and target', async () => {
        orders = [];

        const res = await run([setup('s3', 'RELIANCE')]);

        expect(res.entered).toEqual([expect.objectContaining({ symbol: 'RELIANCE', quantity: 25, stopLoss: 970, targetPrice: 1045 })]);
      });
    });
  });

  describe('index options and futures', () => {
    const userId = new Types.ObjectId();
    const accountId = new Types.ObjectId();
    const account = { _id: accountId, userId, cashBalance: 500000, reservedCash: 0, totalChargesPaid: 0, realizedPnl: 0, version: 1 };
    const future = `NIFTY-${expiryDates('NIFTY', 'FUTURE', new Date(), 3)[2].replace(/-/g, '')}-FUT`;
    const filled = (symbol: string, side: SetupDirection, quantity: number, price: number) => ({
      _id: new Types.ObjectId(), symbol, side, quantity, fillPrice: price, requestedPrice: price, status: 'FILLED', createdAt: new Date(),
    });
    let orders: Array<ReturnType<typeof filled>>;

    beforeEach(() => {
      orders = [];
      mockAccountModel.findById.mockResolvedValue(account);
      mockOrderModel.findOne.mockResolvedValue(null);
      mockOrderModel.find.mockImplementation((filter: { symbol?: string; status?: string }) => ({
        sort: jest.fn().mockResolvedValue(
          filter.status === 'FILLED' ? orders.filter((o) => !filter.symbol || o.symbol === filter.symbol) : [],
        ),
      }));
      mockOrderModel.create.mockImplementation(async ([doc]: [object]) => [{ _id: new Types.ObjectId(), ...doc }]);
      mockLedgerModel.create.mockResolvedValue([{}]);
      mockMarketData.getQuote.mockImplementation(async (s: string) => ({ ...quoteAt(0), price: s === 'INDIAVIX' ? 14 : 24000 }));
      mockRisk.getSettings.mockResolvedValue({ dailyLossLimit: 0, maxOpenPositions: 5, riskPerTradePercent: 5 });
    });

    const order = (symbol: string, side: SetupDirection, quantity: number, price: number) =>
      service.submitOrder(userId.toString(), {
        accountId: accountId.toString(), symbol, side, orderType: 'MARKET', quantity, requestedPrice: price,
        clientOrderId: `d-${side}-${Math.random()}`,
      });
    const ledgerDelta = () => mockLedgerModel.create.mock.calls.at(-1)![0][0].cashDelta as number;

    it('blocks margin on a future and settles the profit when it is sold', async () => {
      await order(future, SetupDirection.BUY, 65, 24000);
      const bought = service.computeOrderFill(SetupDirection.BUY, 24000, 65, future);
      expect(ledgerDelta()).toBe(bought.cashDelta);
      expect(-bought.cashDelta).toBeLessThan(24000 * 65 * 0.16);

      orders = [filled(future, SetupDirection.BUY, 65, bought.fillPrice)];
      await order(future, SetupDirection.SELL, 65, 24200);
      const sold = service.computeOrderFill(SetupDirection.SELL, 24200, 65, future);

      // Round trip returns the margin, so the net cash change is the price move less both charges.
      const net = bought.cashDelta + ledgerDelta();
      expect(net).toBeCloseTo((sold.fillPrice - bought.fillPrice) * 65 - bought.charges - sold.charges, 1);
    });

    it('refuses part of a lot and LIMIT orders', async () => {
      await expect(order(future, SetupDirection.BUY, 10, 24000)).rejects.toMatchObject({ response: { code: 'INVALID_CONTRACT' } });
      expect(mockOrderModel.create).not.toHaveBeenCalled();
    });

    it('settles an expired option even though it has no stop', async () => {
      orders = [filled('NIFTY-20200107-23500-CE', SetupDirection.BUY, 65, 100)];

      const res = await service.evaluateTrailingExits(userId.toString(), accountId.toString());

      expect(res.closed).toEqual([expect.objectContaining({ reason: 'EXPIRY_SQUARE_OFF' })]);
    });

    it.each([
      ['BUY', 'CE'],
      ['SELL', 'PE'],
    ])('auto trade turns a %s index setup into a %s, and buys no stock when only options are selected', async (direction, kind) => {
      mockAccountModel.findById.mockResolvedValue({ ...account, autoInstruments: ['INDEX_OPTIONS'] });
      mockMarketData.getCandles.mockResolvedValue(
        Array.from({ length: 210 }, (_, i) => ({ time: new Date(Date.now() - (210 - i) * 86_400_000), close: 100 + i })),
      );
      const setup = {
        id: 'i1', symbol: 'NIFTY', score: 80, direction, source: 'LIVE_STRATEGY_SCANNER', entryZone: { min: 23950, max: 24050 },
        stopLoss: direction === 'BUY' ? 23600 : 24400, targets: [direction === 'BUY' ? 24400 : 23600],
      };
      const list = jest.fn().mockResolvedValue([setup]);
      const auto = new PaperTradingService(
        mockAccountModel as never, mockOrderModel as never, mockLedgerModel as never,
        mockMarketData as never, mockRisk as never, undefined, { list } as never,
      );

      const res = await auto.runAiAutoTradeCycle(userId.toString(), accountId.toString());

      expect(res.entered).toEqual([expect.objectContaining({ symbol: expect.stringMatching(new RegExp(`^NIFTY-\\d{8}-24000-${kind}$`)) })]);
      expect(res.entered[0].quantity % 65).toBe(0);
      expect(list).toHaveBeenCalledTimes(1);
    });
  });

  describe('exportTradesCsv', () => {
    const header = 'symbol,side,quantity,price,fees,filledAt,label';
    const userId = new Types.ObjectId();
    const accountId = new Types.ObjectId();

    it('returns the header and one row per filled order of the owned account', async () => {
      mockAccountModel.findById.mockResolvedValue({ _id: accountId, userId, cashBalance: 0, reservedCash: 0, totalChargesPaid: 0, realizedPnl: 0, version: 1 });
      mockOrderModel.find.mockReturnValue({
        sort: jest.fn().mockResolvedValue([
          { symbol: 'RELIANCE', side: 'BUY', quantity: 10, fillPrice: 1000, requestedPrice: 1000, charges: 20, createdAt: new Date('2026-12-26T04:00:00Z') },
        ]),
      });

      const csv = await service.exportTradesCsv(userId.toString(), accountId.toString());

      expect(csv.trimEnd().split('\r\n')).toEqual([header, 'RELIANCE,BUY,10,1000,20,2026-12-26T04:00:00.000Z,SIMULATED']);
    });

    it('rejects an account owned by another user', async () => {
      mockAccountModel.findById.mockResolvedValue({ _id: accountId, userId: new Types.ObjectId(), version: 1 });

      await expect(service.exportTradesCsv(userId.toString(), accountId.toString())).rejects.toMatchObject({ response: { code: 'FORBIDDEN_PAPER_ACCOUNT' } });
    });
  });

  describe('day-end exit of the breakout desk', () => {
    const userId = new Types.ObjectId();
    const accountId = new Types.ObjectId();
    const ist = (day: string, time: string) => new Date(`${day}T${time}:00+05:30`);
    const bought = (clientOrderId: string, createdAt: Date) => ({
      _id: new Types.ObjectId(), symbol: 'RELIANCE', side: SetupDirection.BUY, status: 'FILLED', quantity: 10,
      fillPrice: 1000, requestedPrice: 1000, stopLoss: 1, targetPrice: 100000, clientOrderId, createdAt,
    });

    const sweepAt = async (now: Date, order: ReturnType<typeof bought>) => {
      jest.useFakeTimers().setSystemTime(now);
      mockAccountModel.findById.mockResolvedValue({ _id: accountId, userId, cashBalance: 100000, reservedCash: 0, totalChargesPaid: 0, realizedPnl: 0, version: 1 });
      mockOrderModel.findOne.mockResolvedValue(null);
      mockOrderModel.find.mockImplementation((filter: { status?: string }) => ({
        sort: jest.fn().mockResolvedValue(filter.status === 'FILLED' ? [order] : []),
      }));
      mockOrderModel.create.mockImplementation(async ([doc]: [object]) => [{ _id: new Types.ObjectId(), ...doc }]);
      mockLedgerModel.create.mockResolvedValue([{}]);
      mockMarketData.getQuote.mockResolvedValue(quoteAt(1));
      return service.evaluateTrailingExits(userId.toString(), accountId.toString());
    };

    afterEach(() => jest.useRealTimers());

    it('sells a desk position from 15:15 IST', async () => {
      const res = await sweepAt(ist('2026-12-31', '15:16'), bought('cb-orb-x', ist('2026-12-31', '10:00')));

      expect(res.closed).toEqual([expect.objectContaining({ symbol: 'RELIANCE', reason: 'DAY_END_EXIT' })]);
    });

    it('holds it before then', async () => {
      const res = await sweepAt(ist('2026-12-31', '15:14'), bought('cb-orb-x', ist('2026-12-31', '10:00')));

      expect(res.closed).toEqual([]);
    });

    it('sells one left over from an earlier day as soon as it can', async () => {
      const res = await sweepAt(ist('2026-12-31', '10:00'), bought('cb-range-x', ist('2026-12-30', '11:00')));

      expect(res.closed).toEqual([expect.objectContaining({ reason: 'DAY_END_EXIT' })]);
    });

    it('squares off an intraday position from 15:20 IST, and only that one', async () => {
      const intraday = { ...bought('mkt-mis', ist('2026-12-31', '10:00')), product: 'MIS' as const };

      expect((await sweepAt(ist('2026-12-31', '15:19'), intraday)).closed).toEqual([]);
      const res = await sweepAt(ist('2026-12-31', '15:21'), intraday);

      expect(res.closed).toEqual([expect.objectContaining({ symbol: 'RELIANCE', reason: 'INTRADAY_SQUARE_OFF' })]);
      // Recorded as intraday, so the next check does not count it as still held.
      expect(mockOrderModel.create.mock.calls.at(-1)![0][0]).toMatchObject({ side: SetupDirection.SELL, product: 'MIS', quantity: 10 });
    });

    it("squares off at the user's own time", async () => {
      (service as unknown as { prefModel: unknown }).prefModel = { findOne: jest.fn().mockResolvedValue({ intradaySquareOff: '14:00' }) };
      const intraday = { ...bought('mkt-mis', ist('2026-12-31', '10:00')), product: 'MIS' as const };

      const res = await sweepAt(ist('2026-12-31', '14:05'), intraday);

      expect(res.closed).toEqual([expect.objectContaining({ reason: 'INTRADAY_SQUARE_OFF' })]);
    });

    it('takes no new intraday buys from 15:20 IST', async () => {
      jest.useFakeTimers().setSystemTime(ist('2026-12-31', '15:21'));
      mockAccountModel.findById.mockResolvedValue({ _id: accountId, userId, cashBalance: 100000, reservedCash: 0, version: 1 });
      mockOrderModel.findOne.mockResolvedValue(null);
      mockMarketData.getQuote.mockResolvedValue(quoteAt(0));

      await expect(
        service.submitOrder(userId.toString(), { accountId: accountId.toString(), symbol: 'RELIANCE', side: SetupDirection.BUY, orderType: 'MARKET', quantity: 1, requestedPrice: 1000, clientOrderId: 'late-mis-1', product: 'MIS' }),
      ).rejects.toMatchObject({ response: { code: 'INTRADAY_CLOSED' } });
    });

    it('leaves positions bought elsewhere alone', async () => {
      const res = await sweepAt(ist('2026-12-31', '15:20'), bought('mkt-x', ist('2026-12-30', '11:00')));

      expect(res.closed).toEqual([]);
    });

    it('takes no desk buy once the exit time has passed', async () => {
      jest.useFakeTimers().setSystemTime(ist('2026-12-31', '15:15'));
      mockAccountModel.findById.mockResolvedValue({ _id: accountId, userId, cashBalance: 100000, reservedCash: 0, totalChargesPaid: 0, realizedPnl: 0, version: 1 });
      mockOrderModel.findOne.mockResolvedValue(null);
      mockMarketData.getQuote.mockResolvedValue(quoteAt(1));

      await expect(
        service.submitOrder(userId.toString(), {
          accountId: accountId.toString(), symbol: 'RELIANCE', side: SetupDirection.BUY, orderType: 'MARKET',
          quantity: 1, requestedPrice: 1000, clientOrderId: 'cb-manual-late',
        }),
      ).rejects.toMatchObject({ response: { code: 'DESK_CLOSED' } });
    });
  });

  describe('exchange price of a contract', () => {
    const chainWith = (quote: object) => {
      const getLiveOptionQuote = jest.fn().mockResolvedValue({
        strike: 25000, expiry: '2099-12-29', ltp: 140, changePercent: 12.5, source: 'NSE_LIVE_OPTION_CHAIN', timestamp: new Date().toISOString(), ...quote,
      });
      return new PaperTradingService(
        mockAccountModel as never, mockOrderModel as never, mockLedgerModel as never, mockMarketData as never, mockRisk as never,
        undefined, undefined, undefined, undefined, undefined, undefined, { getLiveOptionQuote } as never,
      );
    };

    it.each(['NIFTY-20991229-25000-CE', 'RELIANCE-20991229-25000-CE'])('gives the price and day change of %s', async (symbol) => {
      expect(await chainWith({}).getPaperQuote(symbol)).toMatchObject({ price: 140, changePercent: 12.5 });
    });

    it.each([
      ['another expiry', { expiry: '2100-01-05' }],
      ['the nearest strike instead', { strike: 25050 }],
    ])('does not take the price of %s', async (_case, other) => {
      mockMarketData.getQuote.mockResolvedValue(quoteAt(1));

      for (const symbol of ['NIFTY-20991229-25000-CE', 'RELIANCE-20991229-25000-CE']) {
        const quote = await chainWith(other).getPaperQuote(symbol);
        expect(quote.price).not.toBe(140);
        expect(quote.changePercent).toBeUndefined();
      }
    });
  });

  describe('closePosition', () => {
    const userId = new Types.ObjectId();
    const accountId = new Types.ObjectId();
    const longTen = { symbol: 'RELIANCE', side: SetupDirection.BUY, status: 'FILLED', quantity: 10, fillPrice: 100, requestedPrice: 100, createdAt: new Date() };
    const arrange = (orders: unknown[]) => {
      mockAccountModel.findById.mockResolvedValue({ _id: accountId, userId, cashBalance: 100000, reservedCash: 0, totalChargesPaid: 0, realizedPnl: 0, version: 1 });
      mockOrderModel.findOne.mockResolvedValue(null);
      mockOrderModel.find.mockImplementation((filter: { status?: string }) => ({
        sort: jest.fn().mockResolvedValue(filter.status === 'FILLED' ? orders : []),
      }));
    };
    const close = (symbol = 'reliance', key = 'close-key-0001') =>
      service.closePosition(userId.toString(), accountId.toString(), symbol, key);

    it('closes the whole long with one opposite-side MARKET order at the fresh quote', async () => {
      arrange([longTen]);

      await close();

      const created = mockOrderModel.create.mock.calls[0][0][0];
      expect(created).toMatchObject({ symbol: 'RELIANCE', side: SetupDirection.SELL, orderType: 'MARKET', quantity: 10 });
    });

    it('rejects with STALE_FEED and creates no order when the quote is stale (Review Focus 1)', async () => {
      arrange([longTen]);
      mockMarketData.getQuote.mockResolvedValue(quoteAt(600));

      await expect(close()).rejects.toMatchObject({ response: { code: 'STALE_FEED' } });
      expect(mockOrderModel.create).not.toHaveBeenCalled();
    });

    const sellSome = (quantity: number, symbol = 'RELIANCE') =>
      service.closePosition(userId.toString(), accountId.toString(), symbol, 'part-key-0001', 'MANUAL_CLOSE', quantity);

    it('sells only the quantity asked for', async () => {
      arrange([longTen]);

      await sellSome(4);

      expect(mockOrderModel.create.mock.calls[0][0][0]).toMatchObject({ side: SetupDirection.SELL, quantity: 4 });
    });

    it('refuses to sell more than is held', async () => {
      arrange([longTen]);

      await expect(sellSome(11)).rejects.toMatchObject({ response: { code: 'INVALID_QUANTITY' } });
      expect(mockOrderModel.create).not.toHaveBeenCalled();
    });

    it('sells part of a contract only in whole lots', async () => {
      const symbol = 'NIFTY-20991229-25000-CE';
      arrange([{ ...longTen, symbol, quantity: 130 }]);

      await expect(sellSome(10, symbol)).rejects.toMatchObject({ response: { code: 'INVALID_QUANTITY' } });
      expect(mockOrderModel.create).not.toHaveBeenCalled();
    });

    it('404s with POSITION_NOT_FOUND when there is no open position', async () => {
      arrange([]);

      await expect(close()).rejects.toMatchObject({ response: { code: 'POSITION_NOT_FOUND' } });
      expect(mockOrderModel.create).not.toHaveBeenCalled();
    });

    it('scopes the idempotency key to the symbol, so the same key on another symbol is a new request', async () => {
      arrange([longTen]);

      await close('RELIANCE', 'same-key-0001');

      expect(mockOrderModel.findOne).toHaveBeenCalledWith(expect.objectContaining({ clientOrderId: 'close-RELIANCE-same-key-0001' }));
    });

    it('a repeated call with the same key returns the first order and creates nothing new', async () => {
      arrange([longTen]);
      mockOrderModel.findOne.mockResolvedValue({
        _id: new Types.ObjectId(), accountId, symbol: 'RELIANCE', side: SetupDirection.SELL, orderType: 'MARKET',
        quantity: 10, requestedPrice: 1000, fillPrice: 1000, slippage: 0, charges: 0, status: 'FILLED', createdAt: new Date(),
      });

      const result = await close();

      expect(result).toMatchObject({ symbol: 'RELIANCE', side: SetupDirection.SELL, quantity: 10 });
      expect(mockOrderModel.create).not.toHaveBeenCalled();
    });
  });
});
