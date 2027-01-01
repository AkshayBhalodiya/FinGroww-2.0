import { SetupDirection } from '@atp/types';
import { istDayStart, realisedLossToday, intradayDue, pastSquareOff } from './daily-risk';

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

describe('intraday square-off', () => {
  const at = (day: string, time: string) => new Date(`${day}T${time}:00+05:30`);
  const buy = (quantity: number, product: 'MIS' | 'NRML' | undefined, createdAt: Date) => ({ side: 'BUY', quantity, product, createdAt });
  const sell = (quantity: number, product: 'MIS' | 'NRML' | undefined, createdAt: Date) => ({ side: 'SELL', quantity, product, createdAt });
  const today = at('2026-12-31', '10:00');

  it('sells only what was bought intraday, from 15:20 IST', () => {
    const fills = [buy(10, 'NRML', today), buy(4, 'MIS', today), buy(2, undefined, today)];

    expect(intradayDue(fills, at('2026-12-31', '15:19'))).toBe(0);
    expect(intradayDue(fills, at('2026-12-31', '15:20'))).toBe(4);
  });

  it("uses the user's own square-off time when one is set", () => {
    const fills = [buy(4, 'MIS', today)];

    expect(intradayDue(fills, at('2026-12-31', '14:29'), '14:30')).toBe(0);
    expect(intradayDue(fills, at('2026-12-31', '14:30'), '14:30')).toBe(4);
    expect(pastSquareOff(at('2026-12-31', '14:30'), '14:30')).toBe(true);
  });

  it('sells what an earlier day left over at any time, but not what was bought since', () => {
    const fills = [buy(4, 'MIS', at('2026-12-30', '11:00')), buy(3, 'MIS', today)];

    expect(intradayDue(fills, at('2026-12-31', '10:30'))).toBe(4);
  });

  it('takes sales off, delivery shares first when a sale names no intraday product', () => {
    expect(intradayDue([buy(10, 'MIS', today), sell(10, 'MIS', today)], at('2026-12-31', '15:30'))).toBe(0);
    expect(intradayDue([buy(5, 'NRML', today), buy(5, 'MIS', today), sell(3, 'NRML', today)], at('2026-12-31', '15:30'))).toBe(5);
    expect(intradayDue([buy(5, 'MIS', today), sell(3, undefined, today)], at('2026-12-31', '15:30'))).toBe(2);
    expect(intradayDue([buy(4, 'MIS', at('2026-12-30', '11:00')), sell(4, 'MIS', today), buy(1, 'MIS', today)], at('2026-12-31', '11:00'))).toBe(0);
  });
});
