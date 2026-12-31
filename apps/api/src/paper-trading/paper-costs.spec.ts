import { SetupDirection } from '@atp/types';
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

  it('uses the user slippage, including zero', () => {
    expect(fill({ slippagePct: 0 }).fillPrice).toBe(1000);
    expect(fill({ slippagePct: 1 }).fillPrice).toBe(1010);
  });
});
