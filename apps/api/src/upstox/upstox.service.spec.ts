import { randomBytes } from 'crypto';
import { tokenExpiry, UpstoxService } from './upstox.service';

const key = randomBytes(32).toString('base64');
const settings: Record<string, string> = {
  UPSTOX_API_KEY: 'test-key',
  UPSTOX_API_SECRET: 'test-secret',
  UPSTOX_REDIRECT_URI: 'http://localhost:3000/brokers',
  UPSTOX_OWNER_EMAIL: 'Owner@example.test',
  MFA_ENCRYPTION_KEY: key,
};

function build(env = settings) {
  let row: Record<string, unknown> | null = null;
  const model = {
    findOne: async () => row,
    updateOne: async (_: unknown, change: { $set?: Record<string, unknown>; $unset?: Record<string, unknown> }) => {
      row = { ...(row ?? {}), ...(change.$set ?? {}) };
      for (const field of Object.keys(change.$unset ?? {})) delete row[field];
    },
  };
  const service = new UpstoxService({ get: (name: string) => env[name] } as never, model as never);
  return { service, stored: () => row };
}

const reply = (body: unknown, ok = true) => ({ ok, status: ok ? 200 : 401, json: async () => body });
const side = (ltp: number, oi: number) => ({ market_data: { ltp, oi, prev_oi: oi - 10, volume: 500, close_price: 100, bid_price: ltp - 1, ask_price: ltp + 1 }, option_greeks: { iv: 12.5 } });

describe('Upstox market data', () => {
  const owner = { sub: 'u1', email: 'owner@example.test' };
  let fetchMock: jest.Mock;

  beforeEach(() => {
    jest.useFakeTimers({ now: new Date('2027-01-04T10:00:00+05:30'), doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate', 'setTimeout', 'clearTimeout'] });
    fetchMock = jest.fn();
    global.fetch = fetchMock as never;
  });
  afterEach(() => jest.useRealTimers());

  const logIn = async (service: UpstoxService) => {
    const state = new URL(await service.authorizeUrl(owner)).searchParams.get('state')!;
    fetchMock.mockResolvedValueOnce(reply({ access_token: 'token-abc' }));
    await service.connect(owner, 'code-1', state);
  };

  it('expires a token at the next 03:30 IST', () => {
    expect(tokenExpiry(new Date('2027-01-04T10:00:00+05:30'))).toEqual(new Date('2027-01-05T03:30:00+05:30'));
    expect(tokenExpiry(new Date('2027-01-05T02:30:00+05:30'))).toEqual(new Date('2027-01-05T03:30:00+05:30'));
  });

  it('is only for the owner named in the settings, and only once the keys are set', async () => {
    const { service } = build();
    expect((await service.status(owner)).configured).toBe(true);
    expect((await service.status({ sub: 'u2', email: 'other@example.test' })).allowed).toBe(false);
    await expect(service.authorizeUrl({ sub: 'u2', email: 'other@example.test' })).rejects.toThrow('owner');
    await expect(build({}).service.authorizeUrl(owner)).rejects.toThrow();
  });

  it('logs in once with a matching state and keeps the token encrypted', async () => {
    const { service, stored } = build();
    const url = new URL(await service.authorizeUrl(owner));
    expect(url.origin + url.pathname).toBe('https://api.upstox.com/v2/login/authorization/dialog');
    expect(url.searchParams.get('client_id')).toBe('test-key');

    await expect(service.connect(owner, 'code-1', 'wrong')).rejects.toThrow('again');
    expect(fetchMock).not.toHaveBeenCalled();

    fetchMock.mockResolvedValueOnce(reply({ access_token: 'token-abc' }));
    await service.connect(owner, 'code-1', url.searchParams.get('state')!);
    expect(String(fetchMock.mock.calls[0][1].body)).toContain('grant_type=authorization_code');
    expect(JSON.stringify(stored())).not.toContain('token-abc');
    expect((await service.status(owner)).connected).toBe(true);
    await expect(service.connect(owner, 'code-1', url.searchParams.get('state')!)).rejects.toThrow('again');
  });

  it('reads the nearest NIFTY chain in the shape the option service uses', async () => {
    const { service } = build();
    expect(await service.fetchLiveChain('NIFTY')).toBeNull();
    await logIn(service);
    fetchMock
      .mockResolvedValueOnce(reply({ data: [{ expiry: '2027-01-12' }, { expiry: '2027-01-05' }, { expiry: '2026-12-29' }] }))
      .mockResolvedValueOnce(reply({ data: [
        { strike_price: 25350, underlying_spot_price: 25310, call_options: side(80, 900), put_options: side(120, 400) },
        { strike_price: 25300, underlying_spot_price: 25310, call_options: side(110, 700), put_options: side(90, 800) },
      ] }));

    const chain = await service.fetchLiveChain('NIFTY');

    expect(chain).toMatchObject({ underlying: 'NIFTY', spotPrice: 25310, expiryIso: '2027-01-05', expiriesIso: ['2027-01-05', '2027-01-12'] });
    expect(chain!.rows.map((r) => r.strike)).toEqual([25300, 25350]);
    expect(chain!.rows[0].ce).toMatchObject({ lastPrice: 110, openInterest: 700, changeinOpenInterest: 10, pChange: 10, impliedVolatility: 12.5, buyPrice1: 109, sellPrice1: 111 });
    const [url, init] = fetchMock.mock.calls[2];
    expect(url).toContain('/v2/option/chain?instrument_key=NSE_INDEX%7CNifty+50&expiry_date=2027-01-05');
    expect(init.headers.Authorization).toBe('Bearer token-abc');
  });

  it("adds up today's profit and loss over the open and closed positions", async () => {
    const { service } = build();
    expect(await service.todayPnl(owner)).toEqual({ connected: false });
    await logIn(service);
    fetchMock.mockResolvedValueOnce(reply({ data: [{ realised: 0.45, unrealised: 0 }, { realised: 0, unrealised: -1200.5 }] }));

    expect(await service.todayPnl(owner)).toEqual({ connected: true, pnl: -1200.05 });

    expect(fetchMock.mock.calls[1][0]).toContain('/v2/portfolio/short-term-positions');
    expect(await service.todayPnl({ sub: 'u2', email: 'other@example.test' })).toEqual({ connected: false });
  });

  it('says the profit and loss is unknown rather than guessing it', async () => {
    const { service } = build();
    await logIn(service);

    fetchMock.mockResolvedValueOnce(reply({ data: [{ realised: 100 }] }));
    expect(await service.todayPnl(owner)).toEqual({ connected: true, pnl: null });

    fetchMock.mockRejectedValueOnce(new Error('timeout'));
    expect(await service.todayPnl(owner)).toEqual({ connected: true, pnl: null });

    fetchMock.mockResolvedValueOnce(reply({}, false));
    expect(await service.todayPnl(owner)).toEqual({ connected: true, pnl: null });
  });

  it('lists the holdings and the positions still open, keeping T1 apart', async () => {
    const { service } = build();
    expect(await service.holdings(owner)).toEqual({ connected: false, holdings: null });
    await logIn(service);
    fetchMock
      .mockResolvedValueOnce(reply({ data: [{ trading_symbol: 'YESBANK', exchange: 'NSE', quantity: 36, t1_quantity: 4, average_price: 18.75, last_price: 17.05, pnl: -61.2 }] }))
      .mockResolvedValueOnce(reply({ data: [
        { trading_symbol: 'SBIN', exchange: 'NSE', quantity: 0, average_price: null, last_price: 800, pnl: 0.45 },
        { trading_symbol: 'NIFTY05JAN2725200CE', exchange: 'NFO', quantity: 65, average_price: null, last_price: 120, pnl: 300 },
      ] }));

    expect(await service.holdings(owner)).toEqual({
      connected: true,
      holdings: [
        { symbol: 'YESBANK', exchange: 'NSE', kind: 'HOLDING', quantity: 36, t1Quantity: 4, averagePrice: 18.75, lastPrice: 17.05, pnl: -61.2, invested: 675, charges: expect.any(Number), netPnl: expect.any(Number), breakEven: expect.any(Number) },
        { symbol: 'NIFTY05JAN2725200CE', exchange: 'NFO', kind: 'POSITION', quantity: 65, t1Quantity: 0, averagePrice: null, lastPrice: 120, pnl: 300, invested: null, charges: null, netPnl: null, breakEven: null },
      ],
    });
    expect(fetchMock.mock.calls[1][0]).toContain('/v2/portfolio/long-term-holdings');
    expect(await service.holdings({ sub: 'u2', email: 'other@example.test' })).toEqual({ connected: false, holdings: null });
  });

  it('does not show half a list when one of the two reads fails', async () => {
    const { service } = build();
    await logIn(service);
    fetchMock.mockResolvedValueOnce(reply({ data: [] })).mockRejectedValueOnce(new Error('timeout'));

    expect(await service.holdings(owner)).toEqual({ connected: true, holdings: null });
  });

  it('gives nothing after the token has expired, been refused or been removed', async () => {
    const { service } = build();
    await logIn(service);
    fetchMock.mockResolvedValueOnce(reply({}, false));
    expect(await service.fetchLiveChain('NIFTY')).toBeNull();
    expect((await service.status(owner)).connected).toBe(false);

    await logIn(service);
    await service.disconnect(owner);
    expect((await service.status(owner)).connected).toBe(false);

    await logIn(service);
    jest.setSystemTime(new Date('2027-01-05T04:00:00+05:30'));
    expect((await service.status(owner)).connected).toBe(false);
  });
});

describe('Upstox keys entered in the app', () => {
  const alice = { sub: 'u1', email: 'alice@example.test' };
  const bob = { sub: 'u2', email: 'bob@example.test' };
  const keys = { apiKey: 'b40e12345678942e', apiSecret: 'ui-secret', redirectUri: 'http://localhost:3000/brokers' };
  const onlyCrypto = { MFA_ENCRYPTION_KEY: key };
  let fetchMock: jest.Mock;

  beforeEach(() => {
    fetchMock = jest.fn();
    global.fetch = fetchMock as never;
  });

  it('lets the first user who saves them connect, and nobody else after that', async () => {
    const { service } = build(onlyCrypto);
    expect(await service.status(alice)).toMatchObject({ configured: false, canSave: true, keyHint: null });

    await service.saveKeys(alice, keys);

    expect(await service.status(alice)).toMatchObject({ configured: true, allowed: true, canSave: true, keyHint: 'b40••••42e', redirectUri: keys.redirectUri });
    expect(await service.status(bob)).toMatchObject({ allowed: false, canSave: false, keyHint: null, redirectUri: null });
    await expect(service.saveKeys(bob, keys)).rejects.toThrow('Another');
    await expect(service.removeKeys(bob)).rejects.toThrow('owner');
  });

  it('keeps the secret encrypted and never reports it', async () => {
    const { service, stored } = build(onlyCrypto);
    await service.saveKeys(alice, keys);
    expect(JSON.stringify(stored())).not.toContain('ui-secret');
    expect(JSON.stringify(await service.status(alice))).not.toContain('ui-secret');
  });

  it('logs in with the saved keys', async () => {
    const { service } = build(onlyCrypto);
    await service.saveKeys(alice, keys);
    const url = new URL(await service.authorizeUrl(alice));
    expect(url.searchParams.get('client_id')).toBe(keys.apiKey);
    fetchMock.mockResolvedValueOnce(reply({ access_token: 'token-abc' }));
    await service.connect(alice, 'code-1', url.searchParams.get('state')!);
    expect(String(fetchMock.mock.calls[0][1].body)).toContain('client_secret=ui-secret');
    expect((await service.status(alice)).connected).toBe(true);
  });

  it('keeps the saved secret when an edit leaves it blank, and asks for a new login', async () => {
    const { service } = build(onlyCrypto);
    await service.saveKeys(alice, keys);
    const state = new URL(await service.authorizeUrl(alice)).searchParams.get('state')!;
    fetchMock.mockResolvedValueOnce(reply({ access_token: 'token-abc' }));
    await service.connect(alice, 'code-1', state);

    await service.saveKeys(alice, { apiKey: 'new-key-0000000', redirectUri: keys.redirectUri });

    expect((await service.status(alice)).connected).toBe(false);
    const again = new URL(await service.authorizeUrl(alice)).searchParams.get('state')!;
    fetchMock.mockResolvedValueOnce(reply({ access_token: 'token-def' }));
    await service.connect(alice, 'code-2', again);
    expect(String(fetchMock.mock.calls[1][1].body)).toContain('client_secret=ui-secret');
  });

  it('needs a secret the first time and an encryption key on the server', async () => {
    await expect(build(onlyCrypto).service.saveKeys(alice, { apiKey: 'k', redirectUri: keys.redirectUri })).rejects.toThrow('secret');
    await expect(build({}).service.saveKeys(alice, keys)).rejects.toThrow('MFA_ENCRYPTION_KEY');
  });

  it('leaves saving to the named owner when the server names one', async () => {
    const { service } = build({ MFA_ENCRYPTION_KEY: key, UPSTOX_OWNER_EMAIL: 'alice@example.test' });
    expect((await service.status(bob)).canSave).toBe(false);
    await expect(service.saveKeys(bob, keys)).rejects.toThrow('owner');
    await service.saveKeys(alice, keys);
    expect((await service.status(alice)).allowed).toBe(true);
  });

  it('forgets the keys and the login when removed', async () => {
    const { service, stored } = build(onlyCrypto);
    await service.saveKeys(alice, keys);
    await service.removeKeys(alice);
    expect(await service.status(bob)).toMatchObject({ configured: false, canSave: true });
    expect(JSON.stringify(stored())).not.toContain(keys.apiKey);
  });
});
