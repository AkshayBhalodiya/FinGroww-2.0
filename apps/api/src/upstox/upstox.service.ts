import { BadRequestException, ForbiddenException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { randomBytes } from 'crypto';
import { Model } from 'mongoose';
import { LiveHoldingDto, LiveHoldingsDto, UpstoxStatusDto } from '@atp/types';
import { holdingCosts } from './holding-costs';
import { UpstoxSession, UpstoxSessionDocument } from '../database/schemas/upstox-session.schema';
import { decryptSecret, encryptSecret } from '../mfa/mfa-crypto';
import type { NseLiveChainResult, NseOptionSideData } from '../options/nse-option-chain.provider';

const API = 'https://api.upstox.com/v2';
/** Nifty Bank's key is not in Upstox's documentation; a wrong one just leaves NSE as the source. */
const INSTRUMENTS: Record<string, string> = { NIFTY: 'NSE_INDEX|Nifty 50', BANKNIFTY: 'NSE_INDEX|Nifty Bank' };
const KEY = 'market-data';
const IST_MS = 5.5 * 3_600_000;
const DAY_MS = 86_400_000;
const STATE_MS = 10 * 60_000;
const CHAIN_MS = 5_000;
const EXPIRIES_MS = 3_600_000;
const TIMEOUT_MS = 5_000;

/** Upstox ends every token at 03:30 the following morning, taken here as IST. */
export function tokenExpiry(now: Date): Date {
  const local = now.getTime() + IST_MS;
  const cut = Math.floor(local / DAY_MS) * DAY_MS + 3.5 * 3_600_000;
  return new Date((local < cut ? cut : cut + DAY_MS) - IST_MS);
}

interface UpstoxHeld {
  trading_symbol: string;
  exchange: string;
  product?: string;
  quantity: number;
  t1_quantity?: number;
  average_price?: number | null;
  last_price?: number | null;
  pnl?: number | null;
}

const heldAs = (kind: LiveHoldingDto['kind']) => (row: UpstoxHeld): LiveHoldingDto => {
  const held = {
    symbol: row.trading_symbol,
    exchange: row.exchange,
    kind,
    quantity: row.quantity,
    t1Quantity: row.t1_quantity ?? 0,
    averagePrice: row.average_price ?? null,
    lastPrice: row.last_price ?? null,
    pnl: row.pnl ?? null,
  };
  return { ...held, ...holdingCosts({ ...held, product: row.product }) };
};

interface UpstoxSide {
  market_data?: { ltp?: number; oi?: number; prev_oi?: number; volume?: number; close_price?: number; bid_price?: number; ask_price?: number };
  option_greeks?: { iv?: number };
}

function sideOf(strikePrice: number, side?: UpstoxSide): NseOptionSideData | undefined {
  const data = side?.market_data;
  if (!data) return undefined;
  const { ltp = 0, oi = 0, prev_oi: previous = oi, close_price: close = 0 } = data;
  return {
    strikePrice,
    lastPrice: ltp,
    openInterest: oi,
    changeinOpenInterest: oi - previous,
    totalTradedVolume: data.volume ?? 0,
    pChange: close > 0 ? Math.round(((ltp - close) / close) * 10_000) / 100 : 0,
    buyPrice1: data.bid_price,
    sellPrice1: data.ask_price,
    impliedVolatility: side?.option_greeks?.iv ?? 0,
  };
}

export interface UpstoxUser {
  sub: string;
  email: string;
}

/** Read-only: logs in, reads option chains, holdings and positions. Nothing here places, changes or reads an order. */
@Injectable()
export class UpstoxService {
  private readonly logger = new Logger(UpstoxService.name);
  private readonly chains = new Map<string, { at: number; chain: NseLiveChainResult }>();
  private readonly expiries = new Map<string, { at: number; dates: string[] }>();

  constructor(
    private readonly config: ConfigService,
    @InjectModel(UpstoxSession.name) private readonly sessions: Model<UpstoxSessionDocument>,
  ) {}

  private env(name: string): string {
    return this.config.get<string>(name)?.trim() || '';
  }

  /** Keys saved in the app win over .env; the owner named in .env still decides who may save them. */
  private async settings() {
    const row = await this.sessions.findOne({ key: KEY });
    const cryptoKey = this.env('MFA_ENCRYPTION_KEY');
    const namedOwner = this.env('UPSTOX_OWNER_EMAIL').toLowerCase();
    let secret = '';
    if (row?.appKey && row.appSecret) {
      try {
        secret = decryptSecret(row.appSecret, cryptoKey);
      } catch {
        secret = '';
      }
      return { apiKey: row.appKey, secret, redirectUri: row.redirectUri ?? '', owner: namedOwner || (row.appOwner ?? ''), cryptoKey, namedOwner, saved: true };
    }
    return {
      apiKey: this.env('UPSTOX_API_KEY'),
      secret: this.env('UPSTOX_API_SECRET'),
      redirectUri: this.env('UPSTOX_REDIRECT_URI'),
      owner: namedOwner,
      cryptoKey,
      namedOwner,
      saved: false,
    };
  }

  private static complete(s: { apiKey: string; secret: string; redirectUri: string; owner: string; cryptoKey: string }): boolean {
    return Boolean(s.apiKey && s.secret && s.redirectUri && s.owner && s.cryptoKey);
  }

  private static owns(user: UpstoxUser, owner: string): boolean {
    return Boolean(owner) && user.email.toLowerCase() === owner;
  }

  private async owner(user: UpstoxUser): Promise<boolean> {
    return UpstoxService.owns(user, (await this.settings()).owner);
  }

  private async assertOwner(user: UpstoxUser) {
    const settings = await this.settings();
    if (!UpstoxService.complete(settings)) {
      throw new BadRequestException({ code: 'UPSTOX_NOT_CONFIGURED', message: 'Upstox keys are not set up yet' });
    }
    if (!UpstoxService.owns(user, settings.owner)) {
      throw new ForbiddenException({ code: 'UPSTOX_NOT_OWNER', message: 'Only the owner of the Upstox keys can connect it' });
    }
    return settings;
  }

  /** Saves the app keys from the Upstox developer console. Changing them drops the current login. */
  async saveKeys(user: UpstoxUser, keys: { apiKey: string; apiSecret?: string; redirectUri: string }): Promise<UpstoxStatusDto> {
    const email = user.email.toLowerCase();
    const cryptoKey = this.env('MFA_ENCRYPTION_KEY');
    if (!cryptoKey) {
      throw new BadRequestException({ code: 'UPSTOX_NO_ENCRYPTION_KEY', message: "Set MFA_ENCRYPTION_KEY in the server's .env first; the secret is stored encrypted with it" });
    }
    const named = this.env('UPSTOX_OWNER_EMAIL').toLowerCase();
    if (named && named !== email) {
      throw new ForbiddenException({ code: 'UPSTOX_NOT_OWNER', message: 'Only the owner named on the server can save Upstox keys' });
    }
    const row = await this.sessions.findOne({ key: KEY });
    if (!named && row?.appOwner && row.appOwner !== email) {
      throw new ForbiddenException({ code: 'UPSTOX_NOT_OWNER', message: 'Another user has already set up Upstox on this server' });
    }
    const appSecret = keys.apiSecret ? encryptSecret(keys.apiSecret, cryptoKey) : row?.appSecret;
    if (!appSecret) throw new BadRequestException({ code: 'UPSTOX_SECRET_MISSING', message: 'Enter the API secret as well' });
    await this.forget();
    await this.sessions.updateOne(
      { key: KEY },
      { $set: { key: KEY, appKey: keys.apiKey, appSecret, redirectUri: keys.redirectUri, appOwner: email } },
      { upsert: true },
    );
    return this.status(user);
  }

  /** Forgets the keys entered in the app and the login made with them. */
  async removeKeys(user: UpstoxUser): Promise<UpstoxStatusDto> {
    if (!(await this.owner(user))) {
      throw new ForbiddenException({ code: 'UPSTOX_NOT_OWNER', message: 'Only the owner of the Upstox keys can remove them' });
    }
    await this.forget();
    await this.sessions.updateOne({ key: KEY }, { $unset: { appKey: 1, appSecret: 1, redirectUri: 1, appOwner: 1 } });
    return this.status(user);
  }

  private async token(): Promise<{ value: string; expiresAt: Date } | null> {
    const settings = await this.settings();
    if (!UpstoxService.complete(settings)) return null;
    const row = await this.sessions.findOne({ key: KEY });
    if (!row?.token || !row.expiresAt || row.expiresAt.getTime() <= Date.now()) return null;
    try {
      return { value: decryptSecret(row.token, settings.cryptoKey), expiresAt: row.expiresAt };
    } catch {
      return null;
    }
  }

  async status(user: UpstoxUser): Promise<UpstoxStatusDto> {
    const settings = await this.settings();
    const allowed = UpstoxService.owns(user, settings.owner);
    const token = allowed ? await this.token() : null;
    // With no owner named or saved yet, whoever saves keys first becomes the owner.
    const canSave = Boolean(settings.cryptoKey) && (allowed || !settings.owner);
    return {
      configured: UpstoxService.complete(settings),
      allowed,
      connected: token !== null,
      expiresAt: token?.expiresAt.toISOString() ?? null,
      canSave,
      keyHint: allowed && settings.saved ? `${settings.apiKey.slice(0, 3)}••••${settings.apiKey.slice(-3)}` : null,
      redirectUri: allowed && settings.saved ? settings.redirectUri : null,
    };
  }

  /** Where to send the owner to log in. */
  async authorizeUrl(user: UpstoxUser): Promise<string> {
    const { apiKey, redirectUri } = await this.assertOwner(user);
    const state = randomBytes(24).toString('hex');
    await this.sessions.updateOne({ key: KEY }, { $set: { key: KEY, state, stateExpiresAt: new Date(Date.now() + STATE_MS) } }, { upsert: true });
    const query = new URLSearchParams({ response_type: 'code', client_id: apiKey, redirect_uri: redirectUri, state });
    return `${API}/login/authorization/dialog?${query}`;
  }

  /** Exchanges the code Upstox sent back for a token. */
  async connect(user: UpstoxUser, code: string, state: string): Promise<UpstoxStatusDto> {
    const { apiKey, secret, redirectUri, cryptoKey } = await this.assertOwner(user);
    const row = await this.sessions.findOne({ key: KEY });
    if (!row?.state || row.state !== state || (row.stateExpiresAt?.getTime() ?? 0) <= Date.now()) {
      throw new BadRequestException({ code: 'UPSTOX_STATE', message: 'This login has expired or was already used; start it again' });
    }
    await this.sessions.updateOne({ key: KEY }, { $unset: { state: 1, stateExpiresAt: 1 } });
    const res = await fetch(`${API}/login/authorization/token`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ code, client_id: apiKey, client_secret: secret, redirect_uri: redirectUri, grant_type: 'authorization_code' }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const token = res.ok ? ((await res.json()) as { access_token?: string }).access_token : undefined;
    if (!token) throw new BadRequestException({ code: 'UPSTOX_LOGIN_FAILED', message: `Upstox refused the login (${res.status})` });
    await this.sessions.updateOne({ key: KEY }, { $set: { token: encryptSecret(token, cryptoKey), expiresAt: tokenExpiry(new Date()) } });
    return this.status(user);
  }

  async disconnect(user: UpstoxUser): Promise<UpstoxStatusDto> {
    await this.assertOwner(user);
    await this.forget();
    return this.status(user);
  }

  private async forget(): Promise<void> {
    this.chains.clear();
    this.expiries.clear();
    await this.sessions.updateOne({ key: KEY }, { $unset: { token: 1, expiresAt: 1 } });
  }

  private async read<T>(path: string, query: Record<string, string>, token: string): Promise<T | null> {
    const res = await fetch(`${API}${path}?${new URLSearchParams(query)}`, {
      headers: { Accept: 'application/json', Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    // A token Upstox no longer accepts is dropped, so the page asks for a new login.
    if (res.status === 401) await this.forget();
    if (!res.ok) {
      this.logger.warn(`Upstox ${path} answered ${res.status}`);
      return null;
    }
    return (await res.json()) as T;
  }

  /** The owner's profit or loss for the day. `pnl` is null when connected but Upstox did not give a usable answer. */
  async todayPnl(user: UpstoxUser): Promise<{ connected: false } | { connected: true; pnl: number | null }> {
    const token = (await this.owner(user)) ? await this.token() : null;
    if (!token) return { connected: false };
    const body = await this.read<{ data?: Array<{ realised?: number; unrealised?: number }> }>('/portfolio/short-term-positions', {}, token.value)
      .catch(() => null);
    // Upstox describes `realised` and `unrealised` as the day's P&L of closed and open positions.
    const parts = body?.data?.flatMap((p) => [p.realised, p.unrealised]);
    const known = parts?.every((n) => Number.isFinite(n)) ?? false;
    return { connected: true, pnl: known ? Math.round((parts as number[]).reduce((sum, n) => sum + n, 0) * 100) / 100 : null };
  }

  /** What the owner holds in Upstox. `holdings` is null when not connected or either list could not be read. */
  async holdings(user: UpstoxUser): Promise<LiveHoldingsDto> {
    const token = (await this.owner(user)) ? await this.token() : null;
    if (!token) return { connected: false, holdings: null };
    const list = (path: string) => this.read<{ data?: UpstoxHeld[] }>(path, {}, token.value).then((body) => body?.data).catch(() => undefined);
    const held = await list('/portfolio/long-term-holdings');
    const positions = await list('/portfolio/short-term-positions');
    if (!held || !positions) return { connected: true, holdings: null };
    // A position closed today stays in Upstox's list with quantity 0.
    const open = positions.filter((p) => p.quantity !== 0);
    return { connected: true, holdings: [...held.map(heldAs('HOLDING')), ...open.map(heldAs('POSITION'))] };
  }

  /** Null when not connected or Upstox has nothing, so that the caller uses its other source. */
  async fetchLiveChain(underlying: string, expiry?: string): Promise<NseLiveChainResult | null> {
    const instrument = INSTRUMENTS[underlying];
    const token = instrument ? await this.token() : null;
    if (!token) return null;

    let known = this.expiries.get(underlying);
    if (!known || Date.now() - known.at > EXPIRIES_MS) {
      const contracts = await this.read<{ data?: Array<{ expiry: string }> }>('/option/contract', { instrument_key: instrument }, token.value);
      known = { at: Date.now(), dates: [...new Set((contracts?.data ?? []).map((c) => c.expiry))].sort() };
      if (known.dates.length) this.expiries.set(underlying, known);
    }
    const today = new Date(Date.now() + IST_MS).toISOString().slice(0, 10);
    const upcoming = known.dates.filter((date) => date >= today);
    const chosen = expiry && upcoming.includes(expiry) ? expiry : expiry ? undefined : upcoming[0];
    if (!chosen) return null;

    const cacheKey = `${underlying}|${chosen}`;
    const cached = this.chains.get(cacheKey);
    if (cached && Date.now() - cached.at < CHAIN_MS) return cached.chain;

    const body = await this.read<{ data?: Array<{ strike_price: number; underlying_spot_price: number; call_options?: UpstoxSide; put_options?: UpstoxSide }> }>(
      '/option/chain', { instrument_key: instrument, expiry_date: chosen }, token.value,
    );
    const data = body?.data ?? [];
    const spot = data[0]?.underlying_spot_price ?? 0;
    if (spot <= 0) return null;
    const chain: NseLiveChainResult = {
      underlying,
      spotPrice: spot,
      expiryIso: chosen,
      expiryNse: chosen,
      expiriesIso: upcoming.slice(0, 6),
      rows: data
        .map((row) => ({ strike: row.strike_price, ce: sideOf(row.strike_price, row.call_options), pe: sideOf(row.strike_price, row.put_options) }))
        .sort((a, b) => a.strike - b.strike),
      timestamp: new Date().toISOString(),
    };
    this.chains.set(cacheKey, { at: Date.now(), chain });
    return chain;
  }
}
