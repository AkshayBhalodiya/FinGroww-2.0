import { YahooDevProvider } from './yahoo-dev.provider';

const originalEnv = { ...process.env };
const originalFetch = global.fetch;

function mockFetchOk(price: number, epochSeconds: number) {
  const fetchMock = jest.fn().mockResolvedValue({
    ok: true,
    json: async () => ({
      chart: { result: [{ meta: { symbol: 'RELIANCE.NS', regularMarketPrice: price, regularMarketTime: epochSeconds } }] },
    }),
  });
  global.fetch = fetchMock as unknown as typeof fetch;
  return fetchMock;
}

afterEach(() => {
  process.env = { ...originalEnv };
  global.fetch = originalFetch;
});

describe('YahooDevProvider', () => {
  it('returns null and does not call the network in production without the unlicensed flag', async () => {
    process.env.NODE_ENV = 'production';
    delete process.env.MARKET_DATA_ALLOW_UNLICENSED;
    const fetchMock = mockFetchOk(2980.5, 1798000000);
    await expect(new YahooDevProvider().getQuote('RELIANCE')).resolves.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('maps a Yahoo chart response to a DEVELOPMENT quote outside production', async () => {
    process.env.NODE_ENV = 'development';
    mockFetchOk(2980.5, 1798000000);
    const quote = await new YahooDevProvider().getQuote('RELIANCE');
    expect(quote).toEqual({
      symbol: 'RELIANCE',
      price: 2980.5,
      asOf: new Date(1798000000 * 1000),
      source: 'YAHOO_DEV',
      label: 'DEVELOPMENT',
    });
  });

  it.each([
    ['FINNIFTY', 'NIFTY_FIN_SERVICE.NS'],
    ['MIDCPNIFTY', 'NIFTY_MID_SELECT.NS'],
  ])('asks for the index behind %s', async (symbol, yahoo) => {
    process.env.NODE_ENV = 'development';
    const fetchMock = mockFetchOk(10, 1798000000);
    await new YahooDevProvider().getQuote(symbol);
    expect(String(fetchMock.mock.calls[0][0])).toContain(`/${yahoo}?`);
  });

  it('requests the NSE suffix, URL-encoded', async () => {
    process.env.NODE_ENV = 'development';
    const fetchMock = mockFetchOk(10, 1798000000);
    await new YahooDevProvider().getQuote('M&M');
    expect(String(fetchMock.mock.calls[0][0])).toContain('M%26M.NS');
  });

  it('returns null on a non-OK response, never a zero price', async () => {
    process.env.NODE_ENV = 'development';
    global.fetch = jest.fn().mockResolvedValue({ ok: false, status: 500 }) as unknown as typeof fetch;
    await expect(new YahooDevProvider().getQuote('RELIANCE')).resolves.toBeNull();
  });

  it('returns null on a network error', async () => {
    process.env.NODE_ENV = 'development';
    global.fetch = jest.fn().mockRejectedValue(new Error('offline')) as unknown as typeof fetch;
    await expect(new YahooDevProvider().getQuote('RELIANCE')).resolves.toBeNull();
  });
});

describe('YahooDevProvider daily candles', () => {
  it('maps daily bars and skips a bar with a null open', async () => {
    process.env.NODE_ENV = 'development';
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        chart: {
          result: [{
            timestamp: [1000, 2000, 3000],
            indicators: { quote: [{ open: [10, 11, null], high: [12, 13, 14], low: [9, 10, 11], close: [11, 12, 13], volume: [100, 200, 300] }] },
          }],
        },
      }),
    }) as unknown as typeof fetch;
    const bars = await new YahooDevProvider().getCandles('RELIANCE', '1d', new Date(0), new Date(4000000));
    expect(bars).toEqual([
      { time: new Date(1000 * 1000), open: 10, high: 12, low: 9, close: 11, volume: 100 },
      { time: new Date(2000 * 1000), open: 11, high: 13, low: 10, close: 12, volume: 200 },
    ]);
  });

  it('returns null for intraday intervals and in production without the flag', async () => {
    process.env.NODE_ENV = 'development';
    expect(await new YahooDevProvider().getCandles('RELIANCE', '1m' as never, new Date(0), new Date(1))).toBeNull();
    process.env.NODE_ENV = 'production';
    delete process.env.MARKET_DATA_ALLOW_UNLICENSED;
    expect(await new YahooDevProvider().getCandles('RELIANCE', '1d', new Date(0), new Date(1))).toBeNull();
  });

  it('exposes its source and label for cache keys', () => {
    expect(new YahooDevProvider().source).toBe('YAHOO_DEV');
    expect(new YahooDevProvider().label).toBe('DEVELOPMENT');
  });
});
