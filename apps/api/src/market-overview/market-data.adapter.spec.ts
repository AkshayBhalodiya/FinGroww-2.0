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
              marketState: 'REGULAR',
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
});
