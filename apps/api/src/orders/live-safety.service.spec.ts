import { Types } from 'mongoose';
import { LiveSafetyService } from './live-safety.service';

const userId = new Types.ObjectId().toString();

function build(settings: Record<string, unknown> | null = null, ordersToday = 0, env: Record<string, string> = {}, connections = 0, day: unknown = { connected: false }) {
  const safety = { findOne: jest.fn().mockResolvedValue(settings), findOneAndUpdate: jest.fn() };
  const orders = { countDocuments: jest.fn().mockResolvedValue(ordersToday) };
  const brokers = { countDocuments: jest.fn().mockResolvedValue(connections) };
  const config = { get: jest.fn((key: string, fallback: string) => env[key] ?? fallback) };
  const market = { getQuote: jest.fn().mockResolvedValue({ price: 1200 }) };
  const upstox = { todayPnl: jest.fn().mockResolvedValue(day) };
  const service = new LiveSafetyService(safety as never, orders as never, brokers as never, config as never, market as never, upstox as never);
  return { service, safety, orders, brokers, market, upstox };
}

const order = { symbol: 'reliance', side: 'BUY' as const, quantity: 10, orderType: 'LIMIT' as const, price: 1300 };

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

    expect(await service.refusals(userId, order)).toMatchObject({ estimatedValue: 13000, reasons: ['Your kill switch is on'] });
  });

  it('says why the kill switch was turned on', async () => {
    const { service } = build({ killSwitch: true, killReason: 'Overtrading today', maxOrderValue: 100000, maxOrdersPerDay: 10, dailyLossLimit: 5000 });

    expect((await service.status(userId)).settings.killReason).toBe('Overtrading today');
    expect((await service.refusals(userId, order)).reasons).toEqual(['Your kill switch is on: Overtrading today']);
  });

  it('forgets the reason when the kill switch is turned off, and keeps it through other changes', async () => {
    const { service, safety } = build();
    const saved = () => safety.findOneAndUpdate.mock.calls.at(-1)![1].$set;

    await service.update(userId, { killSwitch: true, killReason: '  Overtrading today  ' });
    expect(saved()).toEqual({ killSwitch: true, killReason: 'Overtrading today' });
    await service.update(userId, { maxOrdersPerDay: 5 });
    expect(saved()).toEqual({ maxOrdersPerDay: 5 });
    await service.update(userId, { killSwitch: false });
    expect(saved()).toEqual({ killSwitch: false, killReason: '' });
  });

  it('refuses an order above the value limit and past the daily count', async () => {
    const { service } = build({ killSwitch: false, maxOrderValue: 10000, maxOrdersPerDay: 2, dailyLossLimit: 5000 }, 2);

    const { reasons } = await service.refusals(userId, order);

    expect(reasons).toEqual(['Order value ₹13,000 is above your limit of ₹10,000', 'You have already placed 2 of 2 live orders today']);
  });

  it('says what would be sent, with the side and the type', async () => {
    const { service } = build();

    expect((await service.refusals(userId, order)).preview).toBe('BUY 10 RELIANCE · limit ₹1,300');
    expect((await service.refusals(userId, { ...order, side: 'SELL', orderType: 'MARKET', price: undefined })).preview).toBe('SELL 10 RELIANCE · market');
  });

  it('values a stop-loss order at its trigger price', async () => {
    const { service, market } = build();

    const result = await service.refusals(userId, { ...order, side: 'SELL', orderType: 'STOP', price: 1100 });

    expect(result).toMatchObject({ estimatedValue: 11000, preview: 'SELL 10 RELIANCE · stop-loss at ₹1,100' });
    expect(market.getQuote).not.toHaveBeenCalled();
  });

  it('prices a market order from the quote', async () => {
    const { service, market } = build();

    const result = await service.refusals(userId, { symbol: 'reliance', side: 'BUY', quantity: 10, orderType: 'MARKET' });

    expect(market.getQuote).toHaveBeenCalledWith('RELIANCE');
    expect(result).toMatchObject({ estimatedValue: 12000, reasons: [] });
  });

  it('refuses a market order it cannot price', async () => {
    const { service, market } = build();
    market.getQuote.mockRejectedValue(new Error('no feed'));

    const { reasons } = await service.refusals(userId, { symbol: 'XYZ', side: 'BUY', quantity: 1, orderType: 'MARKET' });

    expect(reasons).toEqual(['No price for XYZ, so its value cannot be checked']);
  });

  it("refuses new orders once today's loss in Upstox reaches the limit", async () => {
    const { service, upstox } = build(null, 0, {}, 0, { connected: true, pnl: -5000 });

    const result = await service.refusals(userId, order, { email: 'owner@example.test' });

    expect(upstox.todayPnl).toHaveBeenCalledWith({ sub: userId, email: 'owner@example.test' });
    expect(result).toMatchObject({ todayPnl: -5000, reasons: ["Today's loss in Upstox is ₹5,000, which reaches your daily limit of ₹5,000"] });
  });

  it('lets an order through while the loss is under the limit or there is a profit', async () => {
    for (const pnl of [-4999.99, 8000]) {
      const { service } = build(null, 0, {}, 0, { connected: true, pnl });

      expect(await service.refusals(userId, order, { email: 'owner@example.test' })).toMatchObject({ estimatedValue: 13000, todayPnl: pnl, reasons: [], notes: [] });
    }
  });

  it('refuses when Upstox is connected but the loss cannot be read', async () => {
    const { service } = build(null, 0, {}, 0, { connected: true, pnl: null });

    const { reasons } = await service.refusals(userId, order, { email: 'owner@example.test' });

    expect(reasons).toEqual(["Today's profit and loss could not be read from Upstox, so your daily loss limit cannot be checked"]);
  });

  it('says so when the daily loss limit is not checked', async () => {
    const { service } = build();

    const result = await service.refusals(userId, order);

    expect(result).toMatchObject({ todayPnl: null, reasons: [], notes: ['Daily loss limit not checked: Upstox is not connected'] });
  });

  it('counts only orders since midnight IST', async () => {
    const { service, orders } = build();

    await service.refusals(userId, order, { now: new Date('2026-06-15T02:00:00Z') });

    expect(orders.countDocuments).toHaveBeenCalledWith({ userId: new Types.ObjectId(userId), createdAt: { $gte: new Date('2026-06-14T18:30:00Z') } });
  });
});
