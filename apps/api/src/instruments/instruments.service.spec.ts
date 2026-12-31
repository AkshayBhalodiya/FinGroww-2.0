import { BadRequestException, NotFoundException } from '@nestjs/common';
import { CandleInterval, DataFreshness, InstrumentType } from '@atp/types';
import { Types } from 'mongoose';
import { InstrumentsService } from './instruments.service';

describe('InstrumentsService', () => {
  const instrumentModel = {
    estimatedDocumentCount: jest.fn(),
    insertMany: jest.fn(),
    findById: jest.fn(),
    find: jest.fn(),
  };
  const candleModel = {
    bulkWrite: jest.fn(),
  };

  const daily = { getDailyBars: jest.fn() };

  let service: InstrumentsService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new InstrumentsService(instrumentModel as never, candleModel as never, daily as never);
  });

  it('returns and stores bounded candles with simulated-source metadata', async () => {
    const id = new Types.ObjectId();
    instrumentModel.findById.mockResolvedValue({
      _id: id,
      exchange: 'NSE',
      symbol: 'RELIANCE',
      name: 'Reliance Industries Ltd',
      segment: 'EQ',
      instrumentType: InstrumentType.EQUITY,
      lotSize: 1,
      tickSize: 0.05,
    });
    candleModel.bulkWrite.mockResolvedValue({});

    const result = await service.getCandles(
      id.toString(),
      CandleInterval.M15,
      '2026-12-01T00:00:00.000Z',
      '2026-12-01T00:30:00.000Z',
    );

    expect(result.candles).toHaveLength(2);
    expect(result.freshness).toBe(DataFreshness.SIMULATED);
    expect(result.source).toBe('SYNTHETIC_FIXTURE');
    expect(result.label).toBe('SIMULATED');
    expect(candleModel.bulkWrite).toHaveBeenCalledTimes(1);
    expect(candleModel.bulkWrite.mock.calls[0][0]).toHaveLength(2);
  });

  it('rejects unsupported intervals and unpaired date bounds', async () => {
    const id = new Types.ObjectId();
    instrumentModel.findById.mockResolvedValue({
      _id: id,
      exchange: 'NSE',
      symbol: 'RELIANCE',
      name: 'Reliance Industries Ltd',
      segment: 'EQ',
      instrumentType: InstrumentType.EQUITY,
      lotSize: 1,
      tickSize: 0.05,
    });

    await expect(service.getCandles(id.toString(), '2h')).rejects.toThrow(BadRequestException);
    await expect(service.getCandles(id.toString(), CandleInterval.M15, '2026-12-01T00:00:00Z')).rejects.toThrow(
      BadRequestException,
    );
    await expect(
      service.getCandles(
        id.toString(),
        CandleInterval.M15,
        '2026-12-01T00:00:00',
        '2026-12-01T00:30:00',
      ),
    ).rejects.toThrow(BadRequestException);
    const futureFrom = new Date(Date.now() + 60_000).toISOString();
    const futureTo = new Date(Date.now() + 60 * 60_000).toISOString();
    await expect(
      service.getCandles(id.toString(), CandleInterval.M15, futureFrom, futureTo),
    ).rejects.toThrow(BadRequestException);
  });

  it('returns not found for an unknown instrument', async () => {
    instrumentModel.findById.mockResolvedValue(null);
    await expect(service.getById(new Types.ObjectId().toString())).rejects.toThrow(NotFoundException);
  });

  it('returns daily pivot levels labelled HISTORICAL with the provider source', async () => {
    const id = new Types.ObjectId();
    instrumentModel.findById.mockResolvedValue({ _id: id, exchange: 'NSE', symbol: 'RELIANCE', name: 'Reliance', segment: 'EQ', instrumentType: InstrumentType.EQUITY, lotSize: 1, tickSize: 0.05 });
    const bars = Array.from({ length: 20 }, (_, i) => ({ time: new Date(Date.UTC(2026, 0, 1) + i * 86400000), open: 100, high: i === 0 ? 110 : 105, low: i === 0 ? 90 : 95, close: i === 19 ? 100 : 100, volume: 1000 }));
    daily.getDailyBars.mockResolvedValue({ bars, source: 'YAHOO_DEV', label: 'DEVELOPMENT', freshness: DataFreshness.HISTORICAL });

    const res = await service.getLevels(id.toString());
    expect(res).toMatchObject({ symbol: 'RELIANCE', source: 'YAHOO_DEV', freshness: DataFreshness.HISTORICAL, pivot: 100 });
  });

  describe('with a market data provider', () => {
    const marketData = { getCandles: jest.fn(), source: 'YAHOO_DEV', label: 'DEVELOPMENT' };
    const id = new Types.ObjectId();
    const minute = (i: number) => ({ time: new Date(Date.UTC(2026, 0, 1) + i * 60_000), open: 100, high: 101, low: 99, close: 100, volume: 10 });
    let provided: InstrumentsService;

    beforeEach(() => {
      instrumentModel.findById.mockResolvedValue({ _id: id, exchange: 'NSE', symbol: 'RELIANCE', name: 'Reliance', segment: 'EQ', instrumentType: InstrumentType.EQUITY, lotSize: 1, tickSize: 0.05 });
      candleModel.bulkWrite.mockResolvedValue({});
      provided = new InstrumentsService(instrumentModel as never, candleModel as never, daily as never, marketData as never);
    });

    const week = () => provided.getCandles(id.toString(), CandleInterval.M1, '2026-01-01T00:00:00.000Z', '2026-01-08T00:00:00.000Z');

    it('serves a week of one-minute bars, keeping the newest 2000', async () => {
      marketData.getCandles.mockResolvedValue(Array.from({ length: 2100 }, (_, i) => minute(i)));

      const result = await week();

      expect(result.candles).toHaveLength(2000);
      expect(result.candles[0].openTime).toBe(minute(100).time.toISOString());
    });

    it('simulates at most 500 bars when the provider has none', async () => {
      marketData.getCandles.mockResolvedValue([]);

      const result = await week();

      expect(result.label).toBe('SIMULATED');
      expect(result.candles).toHaveLength(500);
      expect(result.from).toBe('2026-01-07T15:40:00.000Z');
    });

    const bar = (ist: string, open: number, high: number, low: number, close: number, volume = 10) =>
      ({ time: new Date(`2026-12-31T${ist}+05:30`), open, high, low, close, volume });

    it('builds three-minute bars from one-minute bars', async () => {
      marketData.getCandles.mockResolvedValue([
        bar('09:15:00', 100, 104, 99, 101), bar('09:16:00', 101, 110, 100, 108), bar('09:17:00', 108, 109, 95, 96),
        bar('09:18:00', 96, 97, 94, 95),
      ]);

      const result = await provided.getCandles(id.toString(), CandleInterval.M3, '2026-12-31T03:45:00.000Z', '2026-12-31T03:51:00.000Z');

      expect(marketData.getCandles.mock.calls.at(-1)[1]).toBe('1m');
      expect(result.candles.map((c) => [c.openTime, c.open, c.high, c.low, c.close, c.volume, c.isClosed])).toEqual([
        ['2026-12-31T03:45:00.000Z', 100, 110, 95, 96, 30, true],
        ['2026-12-31T03:48:00.000Z', 96, 97, 94, 95, 10, true],
      ]);
    });

    it('adds the bar still forming when asked, counting hours from 09:15', async () => {
      jest.useFakeTimers({ now: new Date('2026-12-31T10:40:00+05:30') });
      try {
        // The last row is the source's running price, stamped with the current time.
        marketData.getCandles.mockResolvedValue([
          bar('09:15:00', 100, 105, 99, 102), bar('10:15:00', 102, 106, 101, 103), bar('10:39:30', 107, 107, 107, 107, 0),
        ]);

        const result = await provided.getCandles(id.toString(), CandleInterval.H1, '2026-12-31T03:00:00.000Z', '2026-12-31T05:00:00.000Z', true);

        expect(marketData.getCandles.mock.calls.at(-1)[3]).toEqual(new Date('2026-12-31T10:40:00+05:30'));
        expect(result.candles.map((c) => [c.openTime, c.high, c.close, c.volume, c.isClosed])).toEqual([
          ['2026-12-31T03:45:00.000Z', 105, 102, 10, true],
          ['2026-12-31T04:45:00.000Z', 107, 107, 10, false],
        ]);
      } finally {
        jest.useRealTimers();
      }
    });

    it('folds the closing price row into the last bar of the session', async () => {
      marketData.getCandles.mockResolvedValue([bar('15:29:00', 100, 101, 99, 100), bar('15:30:00', 102, 102, 102, 102, 0)]);

      const result = await provided.getCandles(id.toString(), CandleInterval.M3, '2026-12-31T09:50:00.000Z', '2026-12-31T10:03:00.000Z');

      expect(result.candles.map((c) => [c.openTime, c.high, c.close])).toEqual([['2026-12-31T09:57:00.000Z', 102, 102]]);
    });

    it("counts today's daily bar as closed once the session ends", async () => {
      jest.useFakeTimers({ now: new Date('2026-12-31T16:00:00+05:30') });
      try {
        marketData.getCandles.mockResolvedValue([bar('09:15:00', 100, 105, 99, 102)]);

        const result = await provided.getCandles(id.toString(), CandleInterval.D1, '2026-12-01T00:00:00.000Z', '2026-12-31T00:00:00.000Z', true);

        expect(result.candles.map((c) => c.isClosed)).toEqual([true]);
      } finally {
        jest.useRealTimers();
      }
    });
  });
});
