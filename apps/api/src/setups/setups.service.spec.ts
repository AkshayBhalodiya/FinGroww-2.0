import { BadRequestException, ConflictException } from '@nestjs/common';
import { Types } from 'mongoose';
import { InstrumentType, SetupDirection, SetupStatus, TradeMode, TradeStatus } from '@atp/types';
import { SetupsService } from './setups.service';

describe('SetupsService', () => {
  const mockSetupModel = {
    findById: jest.fn(),
  };
  const mockSetupEventModel = {
    create: jest.fn(),
  };
  const mockAppliedModel = {
    findOne: jest.fn(),
    create: jest.fn(),
  };
  const mockPrefModel = {
    find: jest.fn(),
    findOneAndUpdate: jest.fn(),
  };
  const mockTradesService = {
    create: jest.fn(),
    list: jest.fn(),
  };

  let service: SetupsService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new SetupsService(
      mockSetupModel as never,
      mockSetupEventModel as never,
      mockAppliedModel as never,
      mockPrefModel as never,
      mockTradesService as never,
    );
  });

  it('returns idempotent result without creating duplicate trade', async () => {
    const userId = new Types.ObjectId().toString();
    const setupId = new Types.ObjectId().toString();
    const appliedId = new Types.ObjectId();
    const tradeId = new Types.ObjectId();

    mockAppliedModel.findOne.mockResolvedValue({
      _id: appliedId,
      setupId: new Types.ObjectId(setupId),
      tradeId,
      mode: TradeMode.PAPER,
      quantity: 50,
      userAcknowledgedRisk: true,
    });

    const res = await service.applySetup(userId, setupId, {
      mode: TradeMode.PAPER,
      quantity: 50,
      userAcknowledgedRisk: true,
      idempotencyKey: 'unique-key-123',
    });

    expect(res).toEqual({
      appliedSetupId: appliedId.toString(),
      tradeId: tradeId.toString(),
      mode: TradeMode.PAPER,
      brokerOrderPlaced: false,
      status: TradeStatus.ACTIVE,
    });
    expect(mockTradesService.create).not.toHaveBeenCalled();
  });

  it('rejects an idempotency key reused with a different setup application', async () => {
    const userId = new Types.ObjectId().toString();
    const setupId = new Types.ObjectId();
    mockAppliedModel.findOne.mockResolvedValue({
      _id: new Types.ObjectId(),
      setupId: new Types.ObjectId(),
      tradeId: new Types.ObjectId(),
      mode: TradeMode.PAPER,
      quantity: 50,
      userAcknowledgedRisk: true,
    });

    await expect(
      service.applySetup(userId, setupId.toString(), {
        mode: TradeMode.PAPER,
        quantity: 10,
        userAcknowledgedRisk: true,
        idempotencyKey: 'reused-key',
      }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(mockTradesService.create).not.toHaveBeenCalled();
  });

  it('rejects expired setup application', async () => {
    const userId = new Types.ObjectId().toString();
    const setupId = new Types.ObjectId().toString();

    mockAppliedModel.findOne.mockResolvedValue(null);
    mockSetupModel.findById.mockResolvedValue({
      _id: new Types.ObjectId(setupId),
      symbol: 'RELIANCE',
      instrumentType: InstrumentType.EQUITY,
      direction: SetupDirection.BUY,
      status: SetupStatus.ACTIVE,
      validUntil: new Date(Date.now() - 60000),
    });

    await expect(
      service.applySetup(userId, setupId, {
        mode: TradeMode.PAPER,
        quantity: 10,
        userAcknowledgedRisk: true,
        idempotencyKey: 'unique-key-456',
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('persists a per-user dismissal and hides it from that user\'s feed', async () => {
    const userId = new Types.ObjectId().toString();
    const setupId = new Types.ObjectId();
    mockSetupModel.findById.mockImplementation(() => {
      const doc = { _id: setupId, status: SetupStatus.ACTIVE, validUntil: new Date(Date.now() + 1000) };
      return Object.assign(Promise.resolve(doc), { select: () => Promise.resolve(doc) });
    });
    mockPrefModel.findOneAndUpdate.mockResolvedValue({});
    mockSetupEventModel.create.mockResolvedValue({});
    jest.spyOn(service, 'getById').mockResolvedValue({} as never);

    await service.dismissSetup(userId, setupId.toString());
    expect(mockPrefModel.findOneAndUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ userId: expect.anything(), setupId: expect.anything() }),
      { $set: { state: 'DISMISSED' } },
      { upsert: true },
    );
  });
});

describe('SetupsService monitoring', () => {
  const created = new Date('2026-06-15T04:00:00Z');
  const doc = {
    _id: new Types.ObjectId(), symbol: 'TCS', category: 'STOCKS', direction: SetupDirection.BUY,
    entryZone: { min: 995, max: 1005 }, stopLoss: 970, targets: [1045], status: SetupStatus.ACTIVE,
    createdAt: created, validUntil: new Date('2026-06-16T04:00:00Z'),
  };
  const make = (bars: unknown[] | null) => {
    const setupModel = { find: jest.fn().mockResolvedValue([doc]), updateOne: jest.fn().mockResolvedValue({ modifiedCount: 1 }) };
    const events = { create: jest.fn().mockResolvedValue({}) };
    const service = new SetupsService(
      setupModel as never, events as never, {} as never, {} as never, {} as never,
      { getCandles: jest.fn().mockResolvedValue(bars) } as never,
    );
    return { service, setupModel, events };
  };

  it('moves a setup to failed, with the reason, once its stop is hit', async () => {
    const bars = [{ time: new Date('2026-06-15T04:15:00Z'), high: 1006, low: 960 }];
    const { service, setupModel, events } = make(bars);

    expect(await service.monitorSetups(new Date('2026-06-15T06:00:00Z'))).toBe(1);
    expect(setupModel.updateOne.mock.calls[0][1].$set).toMatchObject({
      status: SetupStatus.STOP_REACHED,
      statusReason: expect.stringContaining('stop ₹970'),
    });
    expect(events.create).toHaveBeenCalledWith(expect.objectContaining({ toStatus: SetupStatus.STOP_REACHED, actor: 'SETUP_MONITOR' }));
  });

  it('changes nothing when prices are unavailable', async () => {
    const { service, setupModel } = make(null);

    expect(await service.monitorSetups(new Date('2026-06-20T06:00:00Z'))).toBe(0);
    expect(setupModel.updateOne).not.toHaveBeenCalled();
  });
});
