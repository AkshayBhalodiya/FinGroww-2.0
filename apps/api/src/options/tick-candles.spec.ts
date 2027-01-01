import { CandleInterval, OptionType } from '@atp/types';
import type { NseOptionChainProvider } from './nse-option-chain.provider';
import { OptionsService } from './options.service';
import { ticksToCandles } from './tick-candles';

const at = (hhmmss: string) => Date.parse(`2026-12-31T${hhmmss}+05:30`);

describe('ticksToCandles', () => {
  it('builds open, high, low and close from the samples in each bucket', () => {
    const candles = ticksToCandles(
      [[at('09:15:00'), 74.5], [at('09:16:10'), 91], [at('09:19:59'), 80], [at('09:20:00'), 82]],
      'NIFTY-20270105-25300-CE',
      CandleInterval.M5,
      at('09:21:00'),
    );

    expect(candles).toHaveLength(2);
    expect(candles[0]).toMatchObject({ open: 74.5, high: 91, low: 74.5, close: 80, isClosed: true });
    expect(candles[0].openTime).toBe(new Date(at('09:15:00')).toISOString());
    expect(candles[1]).toMatchObject({ open: 82, close: 82, isClosed: false });
  });

  it('orders samples and drops prices that are not positive', () => {
    const candles = ticksToCandles([[at('09:16:00'), 12], [at('09:15:00'), 10], [at('09:15:30'), 0]], 'X', CandleInterval.M1);

    expect(candles.map((c) => c.close)).toEqual([10, 12]);
  });
});

describe('OptionsService.getContractChart', () => {
  it('asks for exactly the contract named by the symbol', async () => {
    const fetchContractTicks = jest.fn().mockResolvedValue({ ticks: [[at('09:15:00'), 74.5]], previousClose: 88.1 });
    const service = new OptionsService({ fetchContractTicks } as unknown as NseOptionChainProvider);

    const chart = await service.getContractChart('nifty-20270105-25300-ce', CandleInterval.M5);

    expect(fetchContractTicks).toHaveBeenCalledWith('NIFTY', 25300, OptionType.CE, '2027-01-05');
    expect(chart).toMatchObject({ symbol: 'NIFTY-20270105-25300-CE', underlying: 'NIFTY', previousClose: 88.1 });
    expect(chart?.candles).toHaveLength(1);
    expect(await service.getContractChart('NIFTY', CandleInterval.M5)).toBeNull();
    expect(fetchContractTicks).toHaveBeenCalledTimes(1);
  });
});
