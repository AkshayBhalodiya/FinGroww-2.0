import { BadRequestException } from '@nestjs/common';
import { Types } from 'mongoose';
import { AlertsService } from './alerts.service';

describe('AlertsService advanced alerts', () => {
  const alertModel = { create: jest.fn(), find: jest.fn(), findOneAndUpdate: jest.fn() };
  const notificationModel = { create: jest.fn() };
  let service: AlertsService;
  const userId = new Types.ObjectId().toString();

  beforeEach(() => {
    jest.clearAllMocks();
    service = new AlertsService(alertModel as never, notificationModel as never);
  });

  it('rejects an AND alert that can never be satisfied', async () => {
    await expect(
      service.createAdvancedAlert(userId, {
        symbol: 'nifty',
        logic: 'AND',
        conditions: [
          { conditionType: 'PRICE_ABOVE', targetValue: 25000 },
          { conditionType: 'PRICE_BELOW', targetValue: 24000 },
        ],
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(alertModel.create).not.toHaveBeenCalled();
  });

  it('fires OR alert once and respects the atomic cooldown claim', async () => {
    const id = new Types.ObjectId();
    alertModel.find.mockResolvedValue([
      {
        _id: id,
        userId: new Types.ObjectId(userId),
        symbol: 'NIFTY',
        kind: 'ADVANCED',
        logic: 'OR',
        cooldownMinutes: 60,
        conditionType: 'PRICE_ABOVE',
        targetValue: 25000,
        conditions: [
          { conditionType: 'PRICE_ABOVE', targetValue: 25000 },
          { conditionType: 'PRICE_BELOW', targetValue: 24000 },
        ],
      },
    ]);
    alertModel.findOneAndUpdate.mockResolvedValueOnce({}).mockResolvedValueOnce(null);

    const first = await service.evaluateLivePrices({ NIFTY: 23900 });
    expect(first).toHaveLength(1);
    // advanced alerts stay armed
    expect(alertModel.findOneAndUpdate.mock.calls[0][1].$set).not.toHaveProperty('isActive');

    const second = await service.evaluateLivePrices({ NIFTY: 23900 });
    expect(second).toHaveLength(0);
    expect(notificationModel.create).toHaveBeenCalledTimes(1);
  });

  it('does not fire when AND conditions are only partly met', async () => {
    alertModel.find.mockResolvedValue([
      {
        _id: new Types.ObjectId(),
        userId: new Types.ObjectId(userId),
        symbol: 'TCS',
        kind: 'ADVANCED',
        logic: 'AND',
        cooldownMinutes: 0,
        conditionType: 'PRICE_ABOVE',
        targetValue: 3000,
        conditions: [
          { conditionType: 'PRICE_ABOVE', targetValue: 3000 },
          { conditionType: 'PRICE_BELOW', targetValue: 3200 },
        ],
      },
    ]);
    expect(await service.evaluateLivePrices({ TCS: 3300 })).toHaveLength(0);
    expect(alertModel.findOneAndUpdate).not.toHaveBeenCalled();
  });
});
