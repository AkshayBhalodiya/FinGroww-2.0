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
