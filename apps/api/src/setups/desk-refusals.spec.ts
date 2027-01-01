import mongoose, { Connection, Model, Types } from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { DeskRefusal, DeskRefusalSchema } from '../database/schemas/desk-refusal.schema';
import { DeskRefusalsService } from './desk-refusals.service';
import { replayIntraday } from './rejection-replay';

jest.setTimeout(180_000);

const at = (time: string) => new Date(`2026-12-31T${time}:00+05:30`);
const bar = (time: string, low: number, high: number, close = (low + high) / 2) => ({ time: at(time), open: close, high, low, close });
const trade = { direction: 'BUY' as const, entry: 100, stop: 80, target: 150, rejectedAt: at('10:00') };

describe('replayIntraday', () => {
  it('takes whichever level the price reaches first after the refusal', () => {
    expect(replayIntraday(trade, [bar('09:59', 70, 100), bar('10:01', 95, 155)])).toMatchObject({ verdict: 'MISSED_WINNER', r: 2.5, exit: 150 });
    expect(replayIntraday(trade, [bar('10:01', 79, 110), bar('10:02', 100, 160)])).toMatchObject({ verdict: 'SAVED_LOSS', r: -1, exit: 80 });
  });

  it('assumes the stop when one minute covers both', () => {
    expect(replayIntraday(trade, [bar('10:01', 75, 160)]).verdict).toBe('SAVED_LOSS');
  });

  it('closes at the last price of that day when neither is reached, and reads no other day', () => {
    const nextDay = { ...bar('10:01', 10, 10), time: new Date('2027-01-01T10:01:00+05:30') };
    expect(replayIntraday(trade, [bar('10:01', 95, 115, 110), nextDay])).toMatchObject({ verdict: 'NEUTRAL', r: 0.5, exit: 110 });
    expect(replayIntraday(trade, [nextDay]).verdict).toBe('NO_DATA');
  });
});

describe('DeskRefusalsService', () => {
  let replSet: MongoMemoryReplSet;
  let conn: Connection;
  /* eslint-disable-next-line @typescript-eslint/no-explicit-any */
  let model: Model<any>;
  const userId = new Types.ObjectId();
  const account = { _id: new Types.ObjectId(), userId };
  const refusal = { desk: 'ZTH' as const, symbol: 'NIFTY-20270105-25300-CE', gate: 'CASH_FLOOR', reason: 'Cash would fall below the floor', entry: 100, stop: 80, target: 150 };
  const candles = [{ openTime: at('10:01').toISOString(), open: 100, high: 151, low: 99, close: 150 }];
  const options = { getContractChart: jest.fn() };
  let service: DeskRefusalsService;

  beforeAll(async () => {
    replSet = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
    conn = await mongoose.createConnection(replSet.getUri()).asPromise();
    model = conn.model(DeskRefusal.name, DeskRefusalSchema as never);
    await model.init();
  });

  afterAll(async () => {
    await conn?.close();
    await replSet?.stop();
  });

  beforeEach(async () => {
    await model.deleteMany({});
    options.getContractChart.mockReset().mockResolvedValue({ candles });
    service = new DeskRefusalsService(model as never, options as never);
  });

  const rows = (now = at('18:00'), who = userId.toString()) => service.rows(who, at('00:00'), now);

  it('keeps the first refusal of a contract in a day, and shows it only to its owner', async () => {
    await service.record(account, refusal, at('10:00'));
    await service.record(account, { ...refusal, entry: 120 }, at('11:00'));

    expect(await rows()).toMatchObject([{ service: 'ZTH', symbol: refusal.symbol, entry: 100, direction: 'BUY', verdict: 'PENDING' }]);
    expect(await rows(at('18:00'), new Types.ObjectId().toString())).toEqual([]);
  });

  it('judges after the close and keeps the result when the prices are gone', async () => {
    await service.record(account, refusal, at('10:00'));

    await service.judge(at('14:00'));
    expect(options.getContractChart).not.toHaveBeenCalled();

    await service.judge(at('15:35'));
    options.getContractChart.mockResolvedValue(null);
    await service.judge(at('16:00'));

    expect(options.getContractChart).toHaveBeenCalledTimes(1);
    expect(await rows()).toMatchObject([{ verdict: 'MISSED_WINNER', r: 2.5, exit: 150 }]);
  });

  it('says there are no candles for an earlier day it could not judge', async () => {
    options.getContractChart.mockResolvedValue(null);
    await service.record(account, refusal, at('10:00'));
    await service.judge(at('16:00'));

    expect((await rows(new Date('2027-01-01T18:00:00+05:30')))[0].verdict).toBe('NO_DATA');
  });
});
