import { ForbiddenException } from '@nestjs/common';
import { Types } from 'mongoose';
import { SetupDirection, TradeStatus } from '@atp/types';
import { TradesService } from './trades.service';

describe('TradesService', () => {
  const mockTradeModel = {
    findById: jest.fn(),
  };
  const mockTradeEventModel = {
    create: jest.fn(),
  };

  let service: TradesService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new TradesService(mockTradeModel as never, mockTradeEventModel as never);
  });

  it('enforces tenant/user isolation on trade lookup', async () => {
    const ownerId = new Types.ObjectId();
    const otherUserId = new Types.ObjectId().toString();
    const tradeId = new Types.ObjectId().toString();

    mockTradeModel.findById.mockResolvedValue({
      _id: new Types.ObjectId(tradeId),
      userId: ownerId,
    });

    await expect(service.getById(otherUserId, tradeId)).rejects.toThrow(ForbiddenException);
  });

  it('computes realized P&L on close and records append-only event', async () => {
    const userId = new Types.ObjectId();
    const tradeId = new Types.ObjectId();

    const doc = {
      _id: tradeId,
      userId,
      symbol: 'TCS',
      direction: SetupDirection.BUY,
      plannedEntry: 4000,
      actualEntry: 4000,
      stopLoss: 3950,
      targets: [4100],
      quantity: 10,
      status: TradeStatus.ACTIVE,
      exitPrice: undefined as number | undefined,
      realizedPnl: undefined as number | undefined,
      save: jest.fn().mockResolvedValue(undefined),
    };

    mockTradeModel.findById.mockResolvedValue(doc);
    mockTradeEventModel.create.mockResolvedValue(undefined);

    const closed = await service.close(userId.toString(), tradeId.toString(), 4080, 'Target hit');
    expect(closed.status).toBe(TradeStatus.CLOSED);
    expect(closed.realizedPnl).toBe(800);
    expect(mockTradeEventModel.create).toHaveBeenCalledWith(
      expect.objectContaining({ eventType: 'TRADE_CLOSED' }),
    );
  });
});
