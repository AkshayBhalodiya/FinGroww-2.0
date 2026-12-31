import { Types } from 'mongoose';
import { LiveSafetyService } from './live-safety.service';

const userId = new Types.ObjectId().toString();

function build(settings: Record<string, unknown> | null = null, ordersToday = 0, env: Record<string, string> = {}, connections = 0) {
  const safety = { findOne: jest.fn().mockResolvedValue(settings), findOneAndUpdate: jest.fn() };
  const orders = { countDocuments: jest.fn().mockResolvedValue(ordersToday) };
  const brokers = { countDocuments: jest.fn().mockResolvedValue(connections) };
  const config = { get: jest.fn((key: string, fallback: string) => env[key] ?? fallback) };
  const market = { getQuote: jest.fn().mockResolvedValue({ price: 1200 }) };
  const service = new LiveSafetyService(safety as never, orders as never, brokers as never, config as never, market as never);
  return { service, orders, brokers, market };
}

const order = { symbol: 'reliance', quantity: 10, orderType: 'LIMIT' as const, price: 1300 };

describe('LiveSafetyService', () => {
  it('has safe defaults before the user saves anything', async () => {
    const { service } = build();

    expect((await service.status(userId)).settings).toEqual({
      killSwitch: false, maxOrderValue: 100000, maxOrdersPerDay: 10, dailyLossLimit: 5000,
    });
  });

  it('is never ready, because no order is sent to a broker', async () => {
    const { service } = build(null, 0, { BROKER_EXECUTION_ENABLED: 'true' }, 1);

    const status = await service.status(userId);

    expect(status.ready).toBe(false);
    expect(status.checks.filter((c) => !c.ok).map((c) => c.id)).toEqual(['SENDING']);
  });

  it('does not count a consent record with no broker login as a connected account', async () => {
    const { service, brokers } = build();

    await service.status(userId);

    expect(brokers.countDocuments).toHaveBeenCalledWith({
      userId: new Types.ObjectId(userId),
      status: 'CONNECTED',
      encryptedTokenRef: { $exists: true, $not: /^vault:\/\/pending/ },
    });
  });

  it('refuses everything while the kill switch is on', async () => {
    const { service } = build({ killSwitch: true, maxOrderValue: 100000, maxOrdersPerDay: 10, dailyLossLimit: 5000 });

    expect(await service.refusals(userId, order)).toEqual({ estimatedValue: 13000, reasons: ['Your kill switch is on'] });
  });

  it('refuses an order above the value limit and past the daily count', async () => {
    const { service } = build({ killSwitch: false, maxOrderValue: 10000, maxOrdersPerDay: 2, dailyLossLimit: 5000 }, 2);

    const { reasons } = await service.refusals(userId, order);

    expect(reasons).toEqual(['Order value ₹13,000 is above your limit of ₹10,000', 'You have already placed 2 of 2 live orders today']);
  });

  it('prices a market order from the quote', async () => {
    const { service, market } = build();

    const result = await service.refusals(userId, { symbol: 'reliance', quantity: 10, orderType: 'MARKET' });

    expect(market.getQuote).toHaveBeenCalledWith('RELIANCE');
    expect(result).toEqual({ estimatedValue: 12000, reasons: [] });
  });

  it('refuses a market order it cannot price', async () => {
    const { service, market } = build();
    market.getQuote.mockRejectedValue(new Error('no feed'));

    const { reasons } = await service.refusals(userId, { symbol: 'XYZ', quantity: 1, orderType: 'MARKET' });

    expect(reasons).toEqual(['No price for XYZ, so its value cannot be checked']);
  });

  it('counts only orders since midnight IST', async () => {
    const { service, orders } = build();

    await service.refusals(userId, order, new Date('2026-06-15T02:00:00Z'));

    expect(orders.countDocuments).toHaveBeenCalledWith({ userId: new Types.ObjectId(userId), createdAt: { $gte: new Date('2026-06-14T18:30:00Z') } });
  });
});
