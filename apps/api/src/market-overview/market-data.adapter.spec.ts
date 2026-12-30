import { DataFreshness } from '@atp/types';
import { LiveMarketDataAdapter } from './market-data.adapter';

describe('LiveMarketDataAdapter', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('marks cached values stale and preserves their original timestamp when the feed has no quotes', async () => {
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        chart: {
          result: [{
            meta: {
              regularMarketPrice: 25010,
              chartPreviousClose: 25000,
              regularMarketTime: Math.floor(Date.now() / 1000),
            },
          }],
        },
      }),
    } as Response);
    global.fetch = fetchMock;
    const adapter = new LiveMarketDataAdapter();

    const fresh = await adapter.fetchLiveOverview();
    fetchMock.mockResolvedValue({ ok: false } as Response);
    const stale = await adapter.fetchLiveOverview();

    expect(fresh.freshness).toBe(DataFreshness.LIVE);
    expect(stale.freshness).toBe(DataFreshness.STALE);
    expect(stale.timestamp).toBe(fresh.timestamp);
    expect(stale.indices.every((index) => index.freshness === DataFreshness.STALE)).toBe(true);
  });

  it('derives LIVE or DELAYED from the last trade time, because Yahoo sends no marketState', async () => {
    const freshnessFor = async (ageSeconds: number) => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          chart: {
            result: [{
              meta: {
                regularMarketPrice: 25010,
                chartPreviousClose: 25000,
                regularMarketTime: Math.floor(Date.now() / 1000) - ageSeconds,
              },
            }],
          },
        }),
      } as Response);
      const overview = await new LiveMarketDataAdapter().fetchLiveOverview();
      return [overview.freshness, overview.indices[0]?.freshness];
    };

    expect(await freshnessFor(10)).toEqual([DataFreshness.LIVE, DataFreshness.LIVE]);
    expect(await freshnessFor(3600)).toEqual([DataFreshness.DELAYED, DataFreshness.DELAYED]);
  });
});
