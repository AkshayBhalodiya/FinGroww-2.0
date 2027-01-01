import mongoose, { Connection, Model, Types } from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { SetupDirection } from '@atp/types';
import { PaperAccount, PaperAccountSchema } from '../database/schemas/paper-account.schema';
import { PaperOrder, PaperOrderSchema } from '../database/schemas/paper-order.schema';
import { PaperLedgerEntry, PaperLedgerEntrySchema } from '../database/schemas/paper-ledger-entry.schema';
import { PaperTradingService } from './paper-trading.service';
import { expiryDates, INDEX_CONTRACTS } from './derivatives';

jest.setTimeout(180_000);

describe('stop-loss and stop-limit trigger orders', () => {
  let replSet: MongoMemoryReplSet;
  let conn: Connection;
  /* eslint-disable @typescript-eslint/no-explicit-any */
  let accountModel: Model<any>;
  let orderModel: Model<any>;
  let ledgerModel: Model<any>;
  /* eslint-enable @typescript-eslint/no-explicit-any */
  let price = 1000;
  let service: PaperTradingService;
  let accountId: string;
  const userId = new Types.ObjectId().toString();

  beforeAll(async () => {
    replSet = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
    conn = await mongoose.createConnection(replSet.getUri()).asPromise();
    accountModel = conn.model(PaperAccount.name, PaperAccountSchema as never);
    orderModel = conn.model(PaperOrder.name, PaperOrderSchema as never);
    ledgerModel = conn.model(PaperLedgerEntry.name, PaperLedgerEntrySchema as never);
    await Promise.all([accountModel.init(), orderModel.init(), ledgerModel.init()]);
  });

  afterAll(async () => {
    await conn?.close();
    await replSet?.stop();
  });

  beforeEach(async () => {
    await Promise.all([accountModel.deleteMany({}), orderModel.deleteMany({}), ledgerModel.deleteMany({})]);
    price = 1000;
    service = new PaperTradingService(
      accountModel as never,
      orderModel as never,
      ledgerModel as never,
      { getQuote: async (symbol: string) => ({ symbol, price, asOf: new Date(), source: 'TEST', label: 'DEVELOPMENT' }) } as never,
      { getSettings: jest.fn().mockResolvedValue({ dailyLossLimit: 100000, maxOpenPositions: 5 }) } as never,
    );
    accountId = (await service.createAccount(userId, 'Test', 500000)).id;
  });

  let n = 0;
  const place = (side: SetupDirection, extra: Record<string, unknown> = {}) =>
    service.submitOrder(userId, {
      accountId, symbol: 'RELIANCE', side, orderType: 'MARKET', quantity: 10, requestedPrice: price,
      clientOrderId: `stop-test-${++n}`, ...extra,
    } as never);
  const order = async (id: string) => (await orderModel.findById(id))!;
  const reserved = async () => (await accountModel.findById(accountId))!.reservedCash;
  const run = async (at: number) => {
    price = at;
    await service.fillPendingLimitOrders();
  };

  it('cancels a waiting intraday buy at the square-off time instead of filling it, and frees the money', async () => {
    jest.useFakeTimers({
      now: new Date('2026-12-31T15:00:00+05:30'),
      doNotFake: ['hrtime', 'nextTick', 'performance', 'queueMicrotask', 'setImmediate', 'clearImmediate', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'],
    });
    try {
      const waiting = await place(SetupDirection.BUY, { orderType: 'LIMIT', requestedPrice: 950, product: 'MIS' });
      const carried = await place(SetupDirection.BUY, { orderType: 'LIMIT', requestedPrice: 950 });

      jest.setSystemTime(new Date('2026-12-31T15:21:00+05:30'));
      await run(940);

      expect([(await order(waiting.id)).status, (await order(waiting.id)).cancelReason]).toEqual(['CANCELLED', 'Intraday (MIS) buys stopped for the day']);
      expect((await order(carried.id)).status).toBe('FILLED');
      expect(await reserved()).toBe(0);
    } finally {
      jest.useRealTimers();
    }
  });

  it('a stop buy waits until the price rises to the trigger, then buys at the market', async () => {
    const stop = await place(SetupDirection.BUY, { triggerPrice: 1050 });
    expect([stop.status, stop.triggerPrice]).toEqual(['PENDING', 1050]);
    expect(await reserved()).toBeGreaterThan(10500);

    await run(1049);
    expect((await order(stop.id)).status).toBe('PENDING');

    await run(1060);
    const filled = await order(stop.id);
    expect(filled.status).toBe('FILLED');
    expect(filled.fillPrice).toBeGreaterThanOrEqual(1060);
    expect(await reserved()).toBe(0);
    expect((await service.reconcile(userId, accountId)).balanced).toBe(true);
  });

  it('a stop sell waits until the price falls to the trigger', async () => {
    await place(SetupDirection.BUY);
    const stop = await place(SetupDirection.SELL, { triggerPrice: 950 });

    await run(951);
    expect((await order(stop.id)).status).toBe('PENDING');

    await run(940);
    expect((await order(stop.id)).status).toBe('FILLED');
    expect((await order(stop.id)).fillPrice).toBeLessThanOrEqual(940);
    expect((await service.reconcile(userId, accountId)).balanced).toBe(true);
  });

  it('a stop-limit buy becomes a limit order once triggered', async () => {
    const stop = await place(SetupDirection.BUY, { orderType: 'LIMIT', triggerPrice: 1050, requestedPrice: 1060 });

    await run(1000); // below the limit, but not triggered
    expect((await order(stop.id)).status).toBe('PENDING');

    await run(1080); // triggered past the limit: waits
    expect((await order(stop.id)).status).toBe('PENDING');
    expect((await order(stop.id)).triggeredAt).toBeDefined();

    await run(1040); // back under the limit: fills although under the trigger
    const filled = await order(stop.id);
    expect([filled.status, filled.fillPrice]).toEqual(['FILLED', 1040]);
    expect(await reserved()).toBe(0);
  });

  it.each([
    ['a buy trigger at or below the price', SetupDirection.BUY, { triggerPrice: 1000 }, 'above'],
    ['a sell trigger at or above the price', SetupDirection.SELL, { triggerPrice: 1000 }, 'below'],
    ['a buy limit under its trigger', SetupDirection.BUY, { orderType: 'LIMIT', triggerPrice: 1050, requestedPrice: 1040 }, 'limit'],
    ['a sell limit over its trigger', SetupDirection.SELL, { orderType: 'LIMIT', triggerPrice: 950, requestedPrice: 960 }, 'limit'],
  ])('refuses %s', async (_, side, extra, message) => {
    if (side === SetupDirection.SELL) await place(SetupDirection.BUY);
    await expect(place(side, extra)).rejects.toThrow(new RegExp(message, 'i'));
  });

  it('trades an index future with limit and stop orders in whole lots', async () => {
    const symbol = `NIFTY-${expiryDates('NIFTY', 'FUTURE', new Date())[1].replace(/-/g, '')}-FUT`;
    const lot = INDEX_CONTRACTS.NIFTY.lotSize;
    const stop = await place(SetupDirection.BUY, { symbol, quantity: lot, triggerPrice: price * 2 });
    expect(stop.status).toBe('PENDING');
    const limit = await place(SetupDirection.BUY, { symbol, quantity: lot, orderType: 'LIMIT', requestedPrice: 1 });
    expect(limit.status).toBe('PENDING');
    await expect(place(SetupDirection.BUY, { symbol, quantity: lot + 1, triggerPrice: price * 2 })).rejects.toThrow('lots');
  });

  it('an automatic exit cancels the waiting sell that holds the units', async () => {
    await place(SetupDirection.BUY);
    const stop = await place(SetupDirection.SELL, { triggerPrice: 900 });

    const exit = await service.closePosition(userId, accountId, 'RELIANCE', 'auto-1', 'STOP_LOSS');

    expect(exit.status).toBe('FILLED');
    expect((await order(stop.id)).status).toBe('CANCELLED');
  });
});
