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
  });
});
