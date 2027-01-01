import { CapBandsService, parseSymbols } from './cap-bands';

const csv = (...symbols: string[]) =>
  ['Company Name,Industry,Symbol,Series,ISIN Code', ...symbols.map((s) => `"Name, Ltd",Sector,${s},EQ,INE000000000`)].join('\r\n');

describe('parseSymbols', () => {
  it('reads the symbol column even when a company name holds a comma', () => {
    expect([...parseSymbols(csv('RELIANCE', 'M&M'))!]).toEqual(['RELIANCE', 'M&M']);
  });

  it('refuses a page that is not the list', () => {
    expect(parseSymbols('<html>Access denied</html>')).toBeNull();
  });
});

describe('CapBandsService', () => {
  afterEach(() => jest.restoreAllMocks());

  const answer = (body: string, ok = true) => ({ ok, text: async () => body }) as Response;

  it('calls NIFTY 100 large, NIFTY Midcap 150 mid and the rest small, fetching once a day', async () => {
    const fetched = jest.spyOn(global, 'fetch').mockImplementation(async (url) =>
      answer(String(url).includes('nifty100') ? csv('RELIANCE') : csv('MPHASIS')),
    );
    const bands = new CapBandsService();

    const bandOf = (await bands.load())!;
    await bands.load();

    expect(['RELIANCE', 'MPHASIS', 'TINYCO'].map(bandOf)).toEqual(['LARGE', 'MID', 'SMALL']);
    expect(fetched).toHaveBeenCalledTimes(2);
  });

  it('gives no band at all when a list cannot be read, and tries again next time', async () => {
    const fetched = jest.spyOn(global, 'fetch').mockImplementation(async (url) =>
      String(url).includes('nifty100') ? answer(csv('RELIANCE')) : answer('', false),
    );
    const bands = new CapBandsService();

    expect(await bands.load()).toBeNull();
    expect(await bands.load()).toBeNull();
    expect(fetched).toHaveBeenCalledTimes(4);
  });
});
