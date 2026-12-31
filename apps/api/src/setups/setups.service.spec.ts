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

describe('SetupsService alerts and history', () => {
  const userId = new Types.ObjectId();
  const doc = {
    _id: new Types.ObjectId(), symbol: 'TCS', category: 'STOCKS', direction: SetupDirection.BUY,
    entryZone: { min: 995, max: 1005 }, stopLoss: 970, targets: [1045], status: SetupStatus.ACTIVE,
    createdAt: new Date('2026-06-15T04:00:00Z'), validUntil: new Date('2026-06-16T04:00:00Z'),
  };

  it('tells the people who saved a setup when it is activated', async () => {
    const notifications = { create: jest.fn().mockResolvedValue({}) };
    const messaging = { notify: jest.fn().mockResolvedValue(undefined) };
    const prefs = { find: jest.fn().mockResolvedValue([{ userId }]) };
    const service = new SetupsService(
      { find: jest.fn().mockResolvedValue([doc]), updateOne: jest.fn().mockResolvedValue({ modifiedCount: 1 }) } as never,
      { create: jest.fn().mockResolvedValue({}) } as never,
      {} as never, prefs as never, {} as never,
      { getCandles: jest.fn().mockResolvedValue([{ time: new Date('2026-06-15T04:15:00Z'), high: 1006, low: 998 }]) } as never,
      undefined, undefined, undefined,
      notifications as never, messaging as never,
    );

    await service.monitorSetups(new Date('2026-06-15T06:00:00Z'));

    expect(prefs.find).toHaveBeenCalledWith({ setupId: doc._id, state: 'SAVED' });
    expect(notifications.create).toHaveBeenCalledWith(expect.objectContaining({ userId, title: 'TCS setup activated' }));
    expect(messaging.notify).toHaveBeenCalledWith(userId.toString(), 'TCS setup activated', expect.stringContaining('entry zone'), 'SIGNALS');
  });

  it('lists running setups together with the ones closed in the last 30 days', async () => {
    const limit = jest.fn().mockResolvedValue([]);
    const setupModel = { find: jest.fn().mockReturnValue({ sort: jest.fn().mockReturnValue({ limit }) }) };
    const service = new SetupsService(setupModel as never, {} as never, {} as never, {} as never, {} as never);

    await service.history(new Date('2026-06-30T00:00:00Z'));

    expect(setupModel.find).toHaveBeenCalledWith({
      source: 'LIVE_STRATEGY_SCANNER',
      $or: [{ status: SetupStatus.TRIGGERED }, { closedAt: { $gte: new Date('2026-05-31T00:00:00Z') } }],
    });
  });
});

describe('SetupsService option prices', () => {
  it('never publishes an option premium or price levels, since no market option price is connected', async () => {
    const doc = {
      _id: new Types.ObjectId(), symbol: 'TCS', category: 'STOCKS', direction: 'BUY', strategyType: 's', ruleVersion: 'v',
      validUntil: new Date(Date.now() + 1000),
      rationale: [
        'Trend aligned',
        'Estimated Option Reference: TCS 2480 CE (model-derived estimate, not live chain quote)',
        'Option Contract (SIM): TCS 2480 CE · LTP ₹55',
        'Option Risk Plan: SL ₹30 · Targets ₹80',
      ],
      legs: [{ symbol: 'TCS 2480 CE', strike: 2480, indicativePremium: 55, lotSize: 1, expiry: '2027-01-12' }],
    };
    const setupModel = { find: jest.fn().mockReturnValue({ sort: jest.fn().mockResolvedValue([doc]) }) };
    const service = new SetupsService(setupModel as never, {} as never, {} as never, {} as never, {} as never);

    const [item] = await service.list({});

    expect(item.legs![0]).not.toHaveProperty('indicativePremium');
    expect(item.legs![0].symbol).toBe('TCS 2480 CE');
    expect(item.rationale).toEqual(['Trend aligned']);
  });
});
