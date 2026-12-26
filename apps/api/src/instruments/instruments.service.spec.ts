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

  let service: InstrumentsService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new InstrumentsService(instrumentModel as never, candleModel as never);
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
});
