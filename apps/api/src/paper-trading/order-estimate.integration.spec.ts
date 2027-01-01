import mongoose, { Connection, Model, Types } from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { SetupDirection } from '@atp/types';
import { PaperAccount, PaperAccountSchema } from '../database/schemas/paper-account.schema';
import { PaperOrder, PaperOrderSchema } from '../database/schemas/paper-order.schema';
import { PaperLedgerEntry, PaperLedgerEntrySchema } from '../database/schemas/paper-ledger-entry.schema';
import { PaperTradingService } from './paper-trading.service';
import { expiryDates, INDEX_CONTRACTS } from './derivatives';

jest.setTimeout(180_000);

describe('order cost estimate', () => {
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

  it('quotes the same charge and cash as the order then takes', async () => {
    const estimate = await service.estimateOrder(userId, { symbol: 'RELIANCE', quantity: 10, price: 1000 });
    const filled = await service.submitOrder(userId, {
      accountId, symbol: 'RELIANCE', side: SetupDirection.BUY, orderType: 'MARKET', quantity: 10, requestedPrice: 1000, clientOrderId: 'estimate-1',
    });
    const account = (await accountModel.findById(accountId))!;

    expect(estimate.margin).toBe(false);
    expect(estimate.buy.charges).toBe(filled.charges);
    expect(estimate.buy.cash).toBeCloseTo(500000 - account.cashBalance, 2);
    expect(estimate.sell.cash).toBeLessThan(10000);
  });

  it('asks only the margin of an index future', async () => {
    const expiry = expiryDates('NIFTY', 'FUTURE', new Date())[0]!;
    const lot = INDEX_CONTRACTS.NIFTY.lotSize;
    const estimate = await service.estimateOrder(userId, { symbol: `NIFTY-${expiry.replace(/-/g, '')}-FUT`, quantity: lot, price: 25000 });

    expect(estimate.margin).toBe(true);
    expect(estimate.buy.cash).toBeLessThan(25000 * lot * 0.5);
    expect(estimate.buy.cash).toBeGreaterThan(estimate.buy.charges);
  });
});
