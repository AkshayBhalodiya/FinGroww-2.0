/**
 * Options radar golden zone (G7), ported function by function from FinGroww
 * `js/options-analytics.js`: checks, swing leg, replay state machine and backtest.
 * Constants are the source's: MIN_SAMPLE 5, LOOKBACK 40, MIN_LEG_PCT 0.004, HORIZON 26.
 * Open bars (isClosed === false) are dropped before any calculation.
 */
import { OhlcvBar } from './indicators';

export const MIN_SAMPLE = 5;
const LOOKBACK = 40;
const MIN_LEG_PCT = 0.004;
const HORIZON = 26;
const IST_MS = 5.5 * 3600 * 1000;

type Dir = 'long' | 'short';
type CheckStatus = 'PASS' | 'FAIL' | 'NA';

interface Candle {
  t: number;
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
}

interface Leg {
  dir: Dir;
  start: number;
  end: number;
  from: number;
  to: number;
  zoneHi: number;
  zoneLo: number;
  stop: number;
  target: number;
}

interface Trade {
  i: number;
  leg: Leg;
  res: 'win' | 'loss' | 'open';
  at: number;
}

export type GoldenZoneState = 'WAIT' | 'BUY' | 'IN_PROCESS' | 'COMPLETED' | 'CANCELLED';

export interface GoldenZoneResult {
  checks: { rsi: CheckStatus; vwap: CheckStatus; ema9_21: CheckStatus; volume: CheckStatus; supertrend: CheckStatus; cpr: CheckStatus };
  score: number;
  leg: { from: number; to: number } | null;
  zone: { low: number; high: number } | null;
  state: GoldenZoneState;
  backtest: { samples: number; hitRate: number | null; minSample: typeof MIN_SAMPLE };
}

function dayKey(t: number): string {
  return new Date(t + IST_MS).toISOString().slice(0, 10);
}

/** Source `ema`: seeded with the first value, returns the whole series. */
function emaSeries(values: number[], n: number): number[] {
  const k = 2 / (n + 1);
  const out: number[] = [];
  let prev = 0;
  values.forEach((v, i) => {
    prev = i === 0 ? v : v * k + prev * (1 - k);
    out.push(prev);
  });
  return out;
}

/** Source `rsi`: null during warm-up, 100 when there are no losses. */
function rsi(closes: number[], n = 14): number | null {
  if (closes.length <= n) return null;
  let g = 0;
  let l = 0;
  for (let i = 1; i <= n; i++) {
    const d = closes[i] - closes[i - 1];
    if (d >= 0) g += d;
    else l -= d;
  }
  g /= n;
  l /= n;
  for (let i = n + 1; i < closes.length; i++) {
    const d = closes[i] - closes[i - 1];
    g = (g * (n - 1) + (d > 0 ? d : 0)) / n;
    l = (l * (n - 1) + (d < 0 ? -d : 0)) / n;
  }
  return l === 0 ? 100 : 100 - 100 / (1 + g / l);
}

/** Source `supertrendDir` (ATR(period) with SMA seed, bands ratcheted): 1 or -1, null in warm-up. */
function supertrendDir(c: Candle[], period = 7, mult = 3): 1 | -1 | null {
  if (c.length < period + 2) return null;
  const tr: number[] = c.map((b, i) =>
    i === 0 ? b.h - b.l : Math.max(b.h - b.l, Math.abs(b.h - c[i - 1].c), Math.abs(b.l - c[i - 1].c)),
  );
  const atr: number[] = [];
  let s = 0;
  for (let i = 0; i < c.length; i++) {
    if (i < period) {
      s += tr[i];
      atr.push(i === period - 1 ? s / period : NaN);
    } else {
      atr.push((atr[i - 1] * (period - 1) + tr[i]) / period);
    }
  }
  let fu: number | null = null;
  let fl: number | null = null;
  let dir: 1 | -1 = 1;
  for (let i = period - 1; i < c.length; i++) {
    const mid = (c[i].h + c[i].l) / 2;
    const bu = mid + mult * atr[i];
    const bl = mid - mult * atr[i];
    const pc = i > 0 ? c[i - 1].c : c[i].c;
    fu = fu === null || bu < fu || pc > fu ? bu : fu;
    fl = fl === null || bl > fl || pc < fl ? bl : fl;
    if (dir === 1 && c[i].c < fl) dir = -1;
    else if (dir === -1 && c[i].c > fu) dir = 1;
  }
  return dir;
}

/** Source `checks`: six checks on the latest bar for one direction. */
function checks(c: Candle[], dir: Dir): GoldenZoneResult['checks'] {
  const long = dir === 'long';
  const last = c[c.length - 1];
  const key = dayKey(last.t);
  const day = c.filter((b) => dayKey(b.t) === key);
  const closes = c.map((b) => b.c);
  const mk = (ok: boolean): CheckStatus => (ok ? 'PASS' : 'FAIL');

  const r = rsi(closes, 14);
  const rsiStatus: CheckStatus = r === null ? 'NA' : mk(long ? r > 55 : r < 45);

  let pv = 0;
  let vv = 0;
  for (const b of day) {
    pv += ((b.h + b.l + b.c) / 3) * (b.v || 0);
    vv += b.v || 0;
  }
  const vwapStatus: CheckStatus = vv > 0 ? mk(long ? last.c > pv / vv : last.c < pv / vv) : 'NA';

  const e9 = emaSeries(closes, 9);
  const e21 = emaSeries(closes, 21);
  const a = e9[e9.length - 1];
  const b = e21[e21.length - 1];
  const emaStatus: CheckStatus = closes.length >= 22 ? mk(long ? a > b : a < b) : 'NA';

  const vols = c.slice(-21, -1).map((x) => x.v || 0);
  const avg = vols.length ? vols.reduce((p, q) => p + q, 0) / vols.length : 0;
  // Source reads the second-to-last bar as the "last completed bar" (see Ruling in the ledger).
  const ref = c.length > 1 ? c[c.length - 2].v || 0 : 0;
  const volumeStatus: CheckStatus = avg > 0 && ref > 0 ? mk(ref / avg >= 1.2) : 'NA';

  const sd = supertrendDir(c, 7, 3);
  const stStatus: CheckStatus = sd === null ? 'NA' : mk(long ? sd === 1 : sd === -1);

  const keys: string[] = [];
  for (const x of c) {
    const k = dayKey(x.t);
    if (!keys.includes(k)) keys.push(k);
  }
  const pi = keys.indexOf(key) - 1;
  let cprStatus: CheckStatus = 'NA';
  if (pi >= 0) {
    const pd = c.filter((x) => dayKey(x.t) === keys[pi]);
    const H = Math.max(...pd.map((x) => x.h));
    const L = Math.min(...pd.map((x) => x.l));
    const C = pd[pd.length - 1].c;
    const piv = (H + L + C) / 3;
    const bc = (H + L) / 2;
    const tc = 2 * piv - bc;
    const top = Math.max(tc, bc);
    const bot = Math.min(tc, bc);
    cprStatus = mk(long ? last.c > top : last.c < bot);
  }

  return { rsi: rsiStatus, vwap: vwapStatus, ema9_21: emaStatus, volume: volumeStatus, supertrend: stStatus, cpr: cprStatus };
}

function scoreChecks(list: GoldenZoneResult['checks']): number {
  const used = Object.values(list).filter((x) => x !== 'NA');
  const pass = used.filter((x) => x === 'PASS').length;
  return used.length ? Math.round((pass / used.length) * 1000) / 10 : 0;
}

/** Source `findLeg`: latest swing leg that ends at or before `end` (inclusive). */
function findLeg(c: Candle[], dir: Dir, end: number): Leg | null {
  const from = Math.max(0, end - LOOKBACK + 1);
  let a = -1;
  let b = -1;
  if (dir === 'long') {
    let lo = Infinity;
    for (let i = from; i <= end; i++) {
      if (c[i].l <= lo) {
        lo = c[i].l;
        a = i;
      }
    }
    if (a < 0 || a >= end - 1) return null;
    let hi = -Infinity;
    for (let i = a + 1; i <= end; i++) {
      if (c[i].h >= hi) {
        hi = c[i].h;
        b = i;
      }
    }
    if (b < 0 || (hi - lo) / lo < MIN_LEG_PCT) return null;
    return {
      dir,
      start: a,
      end: b,
      from: lo,
      to: hi,
      zoneHi: hi - 0.5 * (hi - lo),
      zoneLo: hi - 0.618 * (hi - lo),
      stop: lo,
      target: hi,
    };
  }
  let hh = -Infinity;
  for (let i = from; i <= end; i++) {
    if (c[i].h >= hh) {
      hh = c[i].h;
      a = i;
    }
  }
  if (a < 0 || a >= end - 1) return null;
  let ll = Infinity;
  for (let i = a + 1; i <= end; i++) {
    if (c[i].l <= ll) {
      ll = c[i].l;
      b = i;
    }
  }
  if (b < 0 || (hh - ll) / ll < MIN_LEG_PCT) return null;
  return {
    dir,
    start: a,
    end: b,
    from: hh,
    to: ll,
    zoneLo: ll + 0.5 * (hh - ll),
    zoneHi: ll + 0.618 * (hh - ll),
    stop: hh,
    target: ll,
  };
}

function isEntryBar(bar: Candle, leg: Leg): boolean {
  if (leg.dir === 'long') return bar.l <= leg.zoneHi && bar.c >= leg.zoneLo && bar.c > bar.o;
  return bar.h >= leg.zoneLo && bar.c <= leg.zoneHi && bar.c < bar.o;
}

function hitStop(bar: Candle, leg: Leg): boolean {
  return leg.dir === 'long' ? bar.l <= leg.stop : bar.h >= leg.stop;
}

function hitTarget(bar: Candle, leg: Leg): boolean {
  return leg.dir === 'long' ? bar.h >= leg.target : bar.l <= leg.target;
}

/** Source `resolve`: stop first when both are hit in the same bar (conservative). */
function resolve(c: Candle[], leg: Leg, i: number): { r: 'win' | 'loss' | 'open'; at: number } {
  for (let j = i + 1; j < c.length && j <= i + HORIZON; j++) {
    if (hitStop(c[j], leg)) return { r: 'loss', at: j };
    if (hitTarget(c[j], leg)) return { r: 'win', at: j };
  }
  return { r: 'open', at: Math.min(c.length - 1, i + HORIZON) };
}

/** Source `simulate`: walks the candles once; each trade freezes the leg that existed at entry. */
function simulate(c: Candle[], dir: Dir): Trade[] {
  const trades: Trade[] = [];
  let i = LOOKBACK;
  while (i < c.length) {
    const leg = findLeg(c, dir, i - 1);
    if (leg && i > leg.end && isEntryBar(c[i], leg)) {
      const entry = c[i].c;
      const risk = Math.abs(entry - leg.stop);
      const reward = Math.abs(leg.target - entry);
      if (risk > 0 && reward / risk >= 0.5) {
        const res = resolve(c, leg, i);
        trades.push({ i, leg, res: res.r, at: res.at });
        i = res.at + 1;
        continue;
      }
    }
    i++;
  }
  return trades;
}

function backtest(c: Candle[], dir: Dir): { samples: number; hitRate: number | null } {
  let wins = 0;
  let losses = 0;
  for (const t of simulate(c, dir)) {
    if (t.res === 'win') wins++;
    else if (t.res === 'loss') losses++;
  }
  const n = wins + losses;
  return { samples: n, hitRate: n >= MIN_SAMPLE ? Math.round((wins / n) * 1000) / 10 : null };
}

/** Source `replay`: state in the latest session, or the current leg waiting for a pullback. */
function replay(c: Candle[], dir: Dir): { leg: Leg; state: GoldenZoneState } | null {
  const last = c.length - 1;
  const key = dayKey(c[last].t);
  const today = simulate(c, dir).filter((t) => dayKey(c[t.i].t) === key);
  const t = today.length ? today[today.length - 1] : null;
  if (t) {
    if (t.res === 'win') return { leg: t.leg, state: 'COMPLETED' };
    if (t.res === 'loss') return { leg: t.leg, state: 'CANCELLED' };
    return { leg: t.leg, state: t.i === last ? 'BUY' : 'IN_PROCESS' };
  }
  const leg = findLeg(c, dir, last);
  return leg ? { leg, state: 'WAIT' } : null;
}

export function evaluateGoldenZone(bars15m: OhlcvBar[], direction: 'LONG' | 'SHORT'): GoldenZoneResult {
  const dir: Dir = direction === 'LONG' ? 'long' : 'short';
  const candles: Candle[] = bars15m
    .filter((b) => b.isClosed !== false)
    .map((b) => ({ t: Date.parse(b.openTime), o: b.open, h: b.high, l: b.low, c: b.close, v: b.volume }));

  const list = candles.length ? checks(candles, dir) : checks([], dir);
  if (candles.length < 30) {
    return {
      checks: list,
      score: scoreChecks(list),
      leg: null,
      zone: null,
      state: 'WAIT',
      backtest: { samples: 0, hitRate: null, minSample: MIN_SAMPLE },
    };
  }
  const rp = replay(candles, dir);
  const bt = backtest(candles, dir);
  return {
    checks: list,
    score: scoreChecks(list),
    leg: rp ? { from: rp.leg.from, to: rp.leg.to } : null,
    zone: rp ? { low: rp.leg.zoneLo, high: rp.leg.zoneHi } : null,
    state: rp ? rp.state : 'WAIT',
    backtest: { samples: bt.samples, hitRate: bt.hitRate, minSample: MIN_SAMPLE },
  };
}
