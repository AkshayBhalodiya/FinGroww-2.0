import { buildActivity } from './activity';

const at = (time: string) => new Date(`2026-06-15T${time}:00Z`);
const order = { symbol: 'TCS', side: 'SELL', quantity: 5, status: 'FILLED', fillPrice: 90, requestedPrice: 92, createdAt: at('04:00') };
const none = { orders: [], notifications: [], scans: [], rejections: [] };

describe('buildActivity', () => {
  it('merges every source, newest first', () => {
    const feed = buildActivity({
      orders: [order],
      notifications: [{ title: 'TCS setup activated', message: 'in the entry zone', createdAt: at('06:00') }],
      scans: [{ at: at('05:00'), scanned: 200, found: 3, rejected: 2 }],
      rejections: [{ symbol: 'IOC', reason: 'RSI is exhausted', rejectedAt: at('03:00') }],
    });

    expect(feed.map((e) => [e.group, e.title])).toEqual([
      ['RADAR', 'TCS setup activated'],
      ['RADAR', 'Scan'],
      ['ORDERS', 'Order filled · TCS'],
      ['RADAR', 'Rejected · IOC'],
    ]);
    expect(feed[1].detail).toBe('200 scanned · 3 setups · 2 rejected');
    expect(feed[2].detail).toBe('SELL 5 TCS at ₹90');
  });

  it('names a stop or target exit and files tip orders under tips', () => {
    const feed = buildActivity({
      ...none,
      orders: [
        { ...order, exitReason: 'AI_STOP_LOSS_HIT', filledAt: at('08:00') },
        { ...order, side: 'BUY', clientOrderId: 'tip-TCS-1', status: 'PENDING', fillPrice: undefined, createdAt: at('07:00') },
      ],
    });

    expect(feed[0]).toMatchObject({ title: 'Stop loss hit · TCS', group: 'ORDERS', at: at('08:00').toISOString() });
    expect(feed[1]).toMatchObject({ title: 'Order waiting · TCS', group: 'TIPS', detail: 'BUY 5 TCS at ₹92' });
  });

  it('leaves out fill alerts, which the order rows already show', () => {
    const feed = buildActivity({ ...none, notifications: [{ title: 'Paper position closed', message: 'x', category: 'FILLS', createdAt: at('06:00') }] });

    expect(feed).toEqual([]);
  });

  it('spells out a rejection code', () => {
    const feed = buildActivity({ ...none, rejections: [{ symbol: 'IOC', reason: 'LOW_PROBABILITY_SWING', rejectedAt: at('03:00') }] });

    expect(feed[0].detail).toBe('LOW PROBABILITY SWING');
  });

  it('keeps only the latest entries', () => {
    const feed = buildActivity({ ...none, orders: Array.from({ length: 80 }, () => order) });

    expect(feed).toHaveLength(60);
  });
});
