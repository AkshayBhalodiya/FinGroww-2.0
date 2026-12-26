import { SetupDirection } from '@atp/types';
import { istDayStart, realisedLossToday } from './daily-risk';

const now = new Date('2026-12-26T04:30:00Z'); // 10:00 IST on 26 Dec

function fill(side: SetupDirection, quantity: number, price: number, createdAt: string) {
  return { symbol: 'RELIANCE', side, quantity, fillPrice: price, requestedPrice: price, createdAt: new Date(createdAt) };
}

describe('istDayStart', () => {
  it('returns IST midnight expressed in UTC', () => {
    expect(istDayStart(now).toISOString()).toBe('2026-12-25T18:30:00.000Z');
  });
});

describe('realisedLossToday', () => {
  it('sums the loss on today\'s SELL fills against average cost', () => {
    const orders = [fill(SetupDirection.BUY, 10, 100, '2026-12-26T03:00:00Z'), fill(SetupDirection.SELL, 10, 50, '2026-12-26T04:00:00Z')];
    expect(realisedLossToday(orders, now)).toBe(500);
  });

  it('does not count a loss from before IST midnight (yesterday)', () => {
    const orders = [fill(SetupDirection.BUY, 10, 100, '2026-12-25T03:00:00Z'), fill(SetupDirection.SELL, 10, 50, '2026-12-25T06:00:00Z')];
    expect(realisedLossToday(orders, now)).toBe(0);
  });

  it('does not count profit as loss', () => {
    const orders = [fill(SetupDirection.BUY, 10, 100, '2026-12-26T03:00:00Z'), fill(SetupDirection.SELL, 10, 120, '2026-12-26T04:00:00Z')];
    expect(realisedLossToday(orders, now)).toBe(0);
  });
});
