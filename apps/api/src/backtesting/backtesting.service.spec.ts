import { BacktestingService } from './backtesting.service';

describe('BacktestingService', () => {
  const service = new BacktestingService({} as never);

  it('produces reproducible results on identical bars and deducts transaction costs', () => {
    const bars = [100, 105, 110, 115, 112, 108, 114, 120, 125];
    const runA = service.simulateDeterministic(bars, 40);
    const runB = service.simulateDeterministic(bars, 40);
    const runNoCost = service.simulateDeterministic(bars, 0);

    expect(runA).toEqual(runB);
    expect(runA.totalReturnPercent).toBeLessThan(runNoCost.totalReturnPercent);
  });
});
