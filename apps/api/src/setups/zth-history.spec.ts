import { SetupsService } from './setups.service';

describe('index desk scan history', () => {
  const realTimers = ['hrtime', 'nextTick', 'performance', 'queueMicrotask', 'setImmediate', 'clearImmediate', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] as const;
  afterEach(() => jest.useRealTimers());

  const build = (history: unknown) => {
    const bar = { time: new Date('2026-12-30T10:55:00+05:30'), open: 25000, high: 25010, low: 24990, close: 25000, volume: 10 };
    const chain = (pcr: number) => ({
      spotPrice: 25000, pcr, maxPain: 25000, expiry: '2027-01-05', source: 'NSE_LIVE_OPTION_CHAIN',
      strikes: [24950, 25050].map((strike) => ({ strike, ce: { ltp: 100 }, pe: { ltp: 100 } })),
    });
    return new SetupsService(
      {} as never, {} as never, {} as never, {} as never, {} as never,
      { getCandles: async () => [bar] } as never,
      undefined,
      // NIFTY shows a squeeze; BANKNIFTY does not.
      { getLiveOrSimulatedChain: async (name: string) => chain(name === 'NIFTY' ? 1.2 : 1) } as never,
      undefined, undefined, undefined, undefined,
      history as never,
    );
  };

  it('keeps each bar once, and a signal is not overwritten by a later empty check', async () => {
    jest.useFakeTimers({ now: new Date('2026-12-30T11:00:00+05:30'), doNotFake: [...realTimers] });
    const updateOne = jest.fn().mockResolvedValue({});
    await build({ updateOne }).scanZth();

    const [nifty, bank] = updateOne.mock.calls;
    expect(nifty[0]).toEqual({ underlying: 'NIFTY', barTime: new Date('2026-12-30T10:55:00+05:30') });
    expect(nifty[1].$set).toMatchObject({ signal: true, reason: 'Writer Squeeze Breakout (CE 25050)', spot: 25000, pcr: 1.2 });
    expect(bank[1].$setOnInsert).toMatchObject({ signal: false, reason: 'NO_SQUEEZE_WALL' });
    expect(nifty[2]).toEqual({ upsert: true });
  });

  it('keeps nothing outside the scan window, and a failed save does not fail the scan', async () => {
    jest.useFakeTimers({ now: new Date('2026-12-30T16:00:00+05:30'), doNotFake: [...realTimers] });
    const updateOne = jest.fn().mockRejectedValue(new Error('down'));
    await build({ updateOne }).scanZth();
    expect(updateOne).not.toHaveBeenCalled();

    jest.setSystemTime(new Date('2026-12-30T11:00:00+05:30'));
    await expect(build({ updateOne }).scanZth()).resolves.toMatchObject({ windowOpen: true });
  });
});
