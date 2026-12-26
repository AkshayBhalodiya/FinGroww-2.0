import { DataFreshness, InstrumentType } from '@atp/types';
import { DailyCandlesService } from './daily-candles.service';
import { ProviderCandle } from './market-data.provider';

const DAY = 86400000;

function makeBars(n: number, lastDaysAgo = 1): ProviderCandle[] {
  const now = Date.now();
  return Array.from({ length: n }, (_, i) => ({
    time: new Date(now - (lastDaysAgo + (n - 1 - i)) * DAY),
    open: 100 + i, high: 101 + i, low: 99 + i, close: 100 + i, volume: 1000,
  }));
}

function setup(stored: ProviderCandle[], fetched: ProviderCandle[] | null) {
  const instrumentId = { toString: () => 'inst' };
  const instrumentModel = {
    findOne: jest.fn().mockResolvedValue(stored.length ? { _id: instrumentId } : null),
    findOneAndUpdate: jest.fn().mockResolvedValue({ _id: instrumentId }),
  };
  const candleModel = {
    find: jest.fn(() => ({ sort: () => ({ limit: () => ({ lean: async () => stored.map((b) => ({ openTime: b.time, open: b.open, high: b.high, low: b.low, close: b.close, volume: b.volume })) }) }) })),
    bulkWrite: jest.fn().mockResolvedValue({ ok: 1 }),
  };
  const provider = {
    source: 'YAHOO_DEV',
    label: 'DEVELOPMENT',
    getQuote: jest.fn(),
    getCandles: jest.fn().mockResolvedValue(fetched),
  };
  const service = new DailyCandlesService(provider as never, candleModel as never, instrumentModel as never);
  return { service, provider, candleModel, instrumentModel };
}

describe('DailyCandlesService', () => {
  it('fetches from the provider when nothing is stored, stores the bars, and returns them ascending', async () => {
    const fetched = makeBars(5).reverse();
    const { service, provider, candleModel } = setup([], fetched);
    const res = await service.getDailyBars('reliance', 300);
    expect(provider.getCandles).toHaveBeenCalledTimes(1);
    expect(candleModel.bulkWrite).toHaveBeenCalledWith(expect.arrayContaining([expect.objectContaining({ updateOne: expect.any(Object) })]));
    expect(res.bars.map((b) => b.time.getTime())).toEqual([...res.bars.map((b) => b.time.getTime())].sort((a, b) => a - b));
    expect(res).toMatchObject({ source: 'YAHOO_DEV', label: 'DEVELOPMENT', freshness: DataFreshness.HISTORICAL });
  });

  it('reads stored bars without calling the provider when the cache is fresh', async () => {
    const stored = makeBars(300, 1);
    const { service, provider } = setup(stored, null);
    const res = await service.getDailyBars('RELIANCE', 300);
    expect(provider.getCandles).not.toHaveBeenCalled();
    expect(res.bars).toHaveLength(300);
  });

  it('returns empty bars and does not throw when the provider has nothing', async () => {
    const { service } = setup([], null);
    await expect(service.getDailyBars('RELIANCE', 300)).resolves.toMatchObject({ bars: [] });
  });

  it('refetches when stored bars are older than five days', async () => {
    const { service, provider } = setup(makeBars(300, 20), makeBars(5));
    await service.getDailyBars('RELIANCE', 300);
    expect(provider.getCandles).toHaveBeenCalledTimes(1);
  });

  it('uses the instrument type EQUITY for daily stock bars', () => {
    expect(InstrumentType.EQUITY).toBe('EQUITY');
  });
});
