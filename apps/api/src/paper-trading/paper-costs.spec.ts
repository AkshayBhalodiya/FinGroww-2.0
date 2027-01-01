import { SetupDirection } from '@atp/types';
import { Types } from 'mongoose';
import { PaperTradingService } from './paper-trading.service';

describe('computeOrderFill with user cost settings', () => {
  const service = new PaperTradingService({} as never, {} as never, {} as never, {} as never, {} as never);
  const fill = (costs?: { brokeragePerOrder?: number; slippagePct?: number }) =>
    service.computeOrderFill(SetupDirection.BUY, 1000, 10, 'RELIANCE', costs);

  it('keeps the current defaults when the user set nothing', () => {
    expect(fill({})).toEqual(fill());
  });

  it('uses the user brokerage in place of the flat 20', () => {
    expect(fill({ brokeragePerOrder: 0 }).charges).toBeCloseTo(fill().charges - 20, 2);
  });

  it('uses the intraday brokerage for intraday orders, and charges them no depository fee', () => {
    const sell = (product?: 'NRML' | 'MIS') =>
      service.computeOrderFill(SetupDirection.SELL, 1000, 10, 'RELIANCE', { brokeragePerOrder: 20, intradayBrokerage: 5, dpCharge: 16, product }).charges;
    expect(sell('MIS')).toBeCloseTo(sell('NRML') - 15 - 16, 2);
    expect(sell(undefined)).toBe(sell('NRML'));
  });

  describe('brokerage as a percent of the order value', () => {
    // ₹10,000 of turnover: no slippage, so the percentages work out in whole rupees.
    const charges = (symbol: string, costs: Parameters<typeof service.computeOrderFill>[4]) =>
      service.computeOrderFill(SetupDirection.BUY, 1000, 10, symbol, { slippagePct: 0, ...costs }).charges;
    const brokerageOf = (symbol: string, costs: Parameters<typeof service.computeOrderFill>[4]) =>
      charges(symbol, costs) - charges(symbol, { ...costs, brokeragePerOrder: 0, intradayBrokerage: 0, deliveryBrokeragePct: undefined, intradayBrokeragePct: undefined });

    it('charges a delivery order its percent, never more than the rupee amount', () => {
      expect(brokerageOf('RELIANCE', { deliveryBrokeragePct: 0.1 })).toBeCloseTo(10, 2);
      expect(brokerageOf('RELIANCE', { deliveryBrokeragePct: 2.5 })).toBeCloseTo(20, 2);
      expect(brokerageOf('RELIANCE', { deliveryBrokeragePct: 2.5, brokeragePerOrder: 15 })).toBeCloseTo(15, 2);
      expect(brokerageOf('RELIANCE', { deliveryBrokeragePct: 0 })).toBeCloseTo(0, 2);
    });

    it('uses the intraday percent for MIS shares and for futures, with the intraday cap', () => {
      const both = { deliveryBrokeragePct: 0.1, intradayBrokeragePct: 0.05 };
      expect(brokerageOf('RELIANCE', { ...both, product: 'MIS' })).toBeCloseTo(5, 2);
      expect(brokerageOf('NIFTY-20270125-FUT', { ...both, product: 'NRML' })).toBeCloseTo(5, 2);
      expect(brokerageOf('RELIANCE', { intradayBrokeragePct: 0.5, intradayBrokerage: 8, product: 'MIS' })).toBeCloseTo(8, 2);
    });

    it('keeps the flat amount where no percent applies', () => {
      expect(brokerageOf('RELIANCE', { deliveryBrokeragePct: 0.1, product: 'MIS' })).toBeCloseTo(20, 2);
      expect(brokerageOf('RELIANCE', { intradayBrokeragePct: 0.05 })).toBeCloseTo(20, 2);
      expect(brokerageOf('NIFTY-20270125-24500-CE', { deliveryBrokeragePct: 0.1, intradayBrokeragePct: 0.05 })).toBeCloseTo(20, 2);
    });
  });

  it('adds the depository charge to share sales only', () => {
    const sell = (symbol: string, dpCharge?: number) =>
      service.computeOrderFill(SetupDirection.SELL, 1000, 10, symbol, { dpCharge }).charges;
    expect(sell('RELIANCE', 16)).toBeCloseTo(sell('RELIANCE') + 16, 2);
    expect(sell('RELIANCE-20270128-1300-CE', 16)).toBe(sell('RELIANCE-20270128-1300-CE'));
    expect(fill({ dpCharge: 16 } as never).charges).toBe(fill().charges);
  });

  it('opens a new account with the saved starting cash unless an amount is given', async () => {
    const created: Array<{ initialBalance: number }> = [];
    const accounts = {
      create: jest.fn(async (doc) => {
        created.push(doc);
        return { ...doc, _id: new Types.ObjectId(), createdAt: new Date(), updatedAt: new Date() };
      }),
    };
    const prefs = { findOne: jest.fn().mockResolvedValue({ startingCash: 250000 }) };
    const withPrefs = new PaperTradingService(
      accounts as never, {} as never, {} as never, {} as never, {} as never,
      undefined, undefined, undefined, undefined, undefined, undefined, undefined, prefs as never,
    );
    const userId = new Types.ObjectId().toString();
    await withPrefs.createAccount(userId, 'A');
    await withPrefs.createAccount(userId, 'B', 5000);
    expect(created.map((d) => d.initialBalance)).toEqual([250000, 5000]);
  });

  it('uses the user slippage, including zero', () => {
    expect(fill({ slippagePct: 0 }).fillPrice).toBe(1000);
    expect(fill({ slippagePct: 1 }).fillPrice).toBe(1010);
  });
});
