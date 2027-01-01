import { SetupsService } from './setups.service';

const bar = (time: Date, open: number, high: number, low: number, close: number) => ({
  time, open, high, low, close, volume: 1000,
});

function build(marketData: unknown, strategy: unknown, model: unknown) {
  return new SetupsService(
    { updateMany: jest.fn().mockResolvedValue({}) } as never, {} as never, {} as never, {} as never, {} as never,
    marketData as never, strategy as never, undefined, undefined, undefined, undefined,
    model as never,
  );
}

describe('SetupsService rejections', () => {
  it('keeps the levels of a setup the scanner refuses', async () => {
    const start = Date.now() - 60 * 86_400_000;
    const bars = Array.from({ length: 60 }, (_, i) => bar(new Date(start + i * 86_400_000), 100, 101, 99, 100));
    const strategy = {
      // Target only 0.2R away, so the reward gate refuses it.
      evaluateDirectionalSetup: jest.fn((_b, symbol: string) =>
        symbol === 'TCS' ? { direction: 'BUY', entryZone: { min: 100, max: 100 }, stopLoss: 90, targets: [102] } : null,
      ),
      evaluateSwingSetup: jest.fn().mockReturnValue(null),
      evaluatePositionalSetup: jest.fn().mockReturnValue(null),
    };
    const model = { bulkWrite: jest.fn().mockResolvedValue({}) };

    await build({ getCandles: jest.fn().mockResolvedValue(bars) }, strategy, model).scanLiveSetups();

    const [ops] = model.bulkWrite.mock.calls[0];
    expect(ops).toHaveLength(1);
    expect(ops[0].updateOne.upsert).toBe(true);
    expect(ops[0].updateOne.update.$setOnInsert).toMatchObject({
      symbol: 'TCS', service: 'DIRECTIONAL', direction: 'BUY', entry: 100, stop: 90, target: 102,
    });
  });

  it('replays stored rejections against the candles that followed', async () => {
    const stored = {
      symbol: 'TCS', service: 'SWING', gate: 'RSI_EXHAUSTED', reason: 'hot', direction: 'BUY',
      entry: 100, stop: 90, target: 120, rejectedAt: new Date('2026-03-02T05:30:00Z'),
    };
    const limit = jest.fn().mockResolvedValue([stored]);
    const model = { find: jest.fn().mockReturnValue({ sort: jest.fn().mockReturnValue({ limit }) }) };
    const getCandles = jest.fn().mockResolvedValue([bar(new Date('2026-03-03T03:45:00Z'), 100, 121, 99, 118)]);

    const report = await build({ getCandles }, undefined, model).rejectionReport(30, new Date('2026-03-10T12:00:00Z'));

    expect(model.find).toHaveBeenCalledWith({ rejectedAt: { $gte: new Date('2026-02-08T12:00:00Z') } });
    expect(report.summary).toMatchObject({ total: 1, missedWinner: 1, missedR: 2 });
    expect(report.items[0]).toMatchObject({ symbol: 'TCS', verdict: 'MISSED_WINNER', at: '2026-03-02T05:30:00.000Z' });
  });
});
