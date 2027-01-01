import { holdingCosts } from './holding-costs';
import { statutoryCharges } from '../paper-trading/charges';

const held = { exchange: 'NSE', symbol: 'RELIANCE', quantity: 10, averagePrice: 1000, lastPrice: 1100, pnl: 1000 };

describe('holdingCosts', () => {
  it('takes the taxes of buying at the average and selling at the last price off the profit', () => {
    const charges = statutoryCharges('DELIVERY', 'BUY', 10000, 0) + statutoryCharges('DELIVERY', 'SELL', 11000, 0);

    const costs = holdingCosts(held);

    expect(costs).toMatchObject({ invested: 10000, charges: Math.round(charges * 100) / 100 });
    expect(costs.netPnl).toBe(Math.round((1000 - charges) * 100) / 100);
  });

  it('gives the price at which selling pays for the buy and both sets of taxes', () => {
    const { breakEven } = holdingCosts(held);
    const net = (price: number) =>
      (price - 1000) * 10 - statutoryCharges('DELIVERY', 'BUY', 10000, 0) - statutoryCharges('DELIVERY', 'SELL', price * 10, 0);

    expect(net(breakEven!)).toBeGreaterThanOrEqual(0);
    expect(net(breakEven! - 0.05)).toBeLessThan(0);
  });

  it('uses the intraday and the option rates where they apply', () => {
    expect(holdingCosts({ ...held, product: 'I' }).charges).toBe(
      Math.round((statutoryCharges('INTRADAY', 'BUY', 10000, 0) + statutoryCharges('INTRADAY', 'SELL', 11000, 0)) * 100) / 100,
    );
    expect(holdingCosts({ ...held, exchange: 'NFO', symbol: 'NIFTY05JAN2725200CE' }).charges).toBe(
      Math.round((statutoryCharges('OPTION', 'BUY', 10000, 0) + statutoryCharges('OPTION', 'SELL', 11000, 0)) * 100) / 100,
    );
  });

  it('says nothing about charges it cannot work out', () => {
    const none = { charges: null, netPnl: null, breakEven: null };

    expect(holdingCosts({ ...held, averagePrice: null })).toEqual({ invested: null, ...none });
    expect(holdingCosts({ ...held, quantity: -65 })).toEqual({ invested: null, ...none });
    expect(holdingCosts({ ...held, exchange: 'MCX' })).toEqual({ invested: 10000, ...none });
  });
});
