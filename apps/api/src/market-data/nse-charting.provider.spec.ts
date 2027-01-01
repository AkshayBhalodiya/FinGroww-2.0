import { NseChartingProvider } from './nse-charting.provider';
import { CompositeMarketDataProvider } from './composite-market-data.provider';
import { YahooDevProvider } from './yahoo-dev.provider';

describe('NseChartingProvider & CompositeMarketDataProvider', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it('parses quote from NSE equity endpoint after cookie warm-up', async () => {
    global.fetch = jest
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        headers: new Headers({ 'set-cookie': 'nsit=abc123; Path=/, bm_sv=xyz; Path=/' }),
      } as unknown as Response)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          priceInfo: { lastPrice: 2945.5 },
          metadata: { lastUpdateTime: '2026-12-26T09:30:00.000Z' },
        }),
      } as unknown as Response);

    const nse = new NseChartingProvider();
    const quote = await nse.getQuote('reliance');
    expect(quote).not.toBeNull();
    expect(quote?.symbol).toBe('RELIANCE');
    expect(quote?.price).toBe(2945.5);
    expect(quote?.source).toBe('NSE_CHARTING');
    expect(quote?.label).toBe('DEVELOPMENT');
  });

  it('returns null when NSE blocks or fails', async () => {
    global.fetch = jest.fn().mockResolvedValue({ ok: false, status: 403, headers: new Headers() } as unknown as Response);
    const nse = new NseChartingProvider();
    expect(await nse.getQuote('TCS')).toBeNull();
  });

  it.each([
    ['a network failure', () => jest.fn().mockRejectedValue(new Error('timeout'))],
    ['a refusal', () => jest.fn().mockResolvedValue({ ok: false, status: 403, headers: new Headers() } as unknown as Response)],
  ])('stops calling NSE for a while after %s, then tries again', async (_label, makeFetch) => {
    const fetchMock = makeFetch();
    global.fetch = fetchMock;
    const clock = jest.spyOn(Date, 'now').mockReturnValue(1_000_000);
    const nse = new NseChartingProvider();
    await nse.getQuote('TCS');
    const calls = fetchMock.mock.calls.length;

    expect(await nse.getQuote('INFY')).toBeNull();
    expect(fetchMock.mock.calls.length).toBe(calls);

    clock.mockReturnValue(1_000_000 + 5 * 60_000 + 1);
    await nse.getQuote('INFY');
    expect(fetchMock.mock.calls.length).toBeGreaterThan(calls);
  });

  it.each(['NIFTY', 'FINNIFTY', 'MIDCPNIFTY'])('does not ask the equity endpoint for the index %s', async (symbol) => {
    const fetchMock = jest.fn();
    global.fetch = fetchMock;
    expect(await new NseChartingProvider().getQuote(symbol)).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('CompositeMarketDataProvider falls back to Yahoo when NSE returns null', async () => {
    const nse = new NseChartingProvider();
    const yahoo = new YahooDevProvider();
    jest.spyOn(nse, 'getQuote').mockResolvedValue(null);
    jest.spyOn(yahoo, 'getQuote').mockResolvedValue({
      symbol: 'TCS',
      price: 4120,
      asOf: new Date('2026-12-26T09:30:00.000Z'),
      source: 'YAHOO_DEV',
      label: 'DEVELOPMENT',
    });

    const composite = new CompositeMarketDataProvider(nse, yahoo);
    const quote = await composite.getQuote('TCS');
    expect(quote?.source).toBe('YAHOO_DEV');
    expect(quote?.price).toBe(4120);
  });
});
