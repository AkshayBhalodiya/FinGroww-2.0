'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { PAPER_INDICES, OptionType, SetupDirection } from '@atp/types';
import { Card } from '../../components/ui/Primitives';
import { WaitingOrders } from '../../components/WaitingOrders';
import { apiClient, submitOrderWithConfirm } from '../../lib/api';
import { ParsedTip, TipActivity, TipLimits, bookAtOf, parseTip, riskBlock, sizeTip, tipScore, tipSellQuantity } from '../../lib/tips';
import { tradingAccount } from '../../lib/trading-account';

interface InboxItem {
  id: string;
  text: string;
  createdAt: string;
  outcome?: string;
}

/** What the tip would trade right now, or why it cannot. */
type Lookup = { symbol: string; price: number; lotSize: number; held: number; accountId: string; accountName: string; activity: TipActivity } | { problem: string };

const INBOX_KEY = 'atp_tip_history';
const SETTINGS_KEY = 'atp_tip_settings';

/** How one portfolio acts on a pasted tip. */
interface TipSettings extends TipLimits {
  amount: number;
  trailMode: 'OFF' | 'AUTO' | 'TARGETS' | 'COST' | 'PERCENT';
  /** How far below the best price the stop follows, when trailMode is PERCENT. */
  trailPct: number;
  sizing: 'AMOUNT' | 'FIXED';
  /** Lots of a contract, or shares, when sizing is FIXED. */
  fixed: number;
  requireStop: boolean;
  /** Percent sold at each target before the last, e.g. "50, 25". */
  book: string;
}
const DEFAULTS: TipSettings = { amount: 25000, trailMode: 'AUTO', trailPct: 10, sizing: 'AMOUNT', fixed: 1, requireStop: false, book: '', maxPrice: 0, abovePct: 0, offPct: 0, maxPerDay: 0, maxOpen: 0, lossStop: 0 };

const TRAIL_MODES: Array<[TipSettings['trailMode'], string, string]> = [
  ['OFF', "Off: the tip's stop-loss stays", 'The stop-loss stays where the tip put it.'],
  ['AUTO', 'Automatic as the price rises', 'Moves to cost halfway to the target, then keeps part of the gain.'],
  ['TARGETS', 'Step up at each target', 'To cost at the 1st target, then to the target before. Market buys only.'],
  ['COST', 'To cost at the 1st target, then stay', 'Market buys only.'],
  ['PERCENT', 'Follow the price by a percent', 'Stays that far below the best price seen. Needs a stop-loss to start from.'],
];

const LIMIT_FIELDS: Array<[keyof TipLimits, string]> = [
  ['maxPrice', 'Max entry price (₹)'],
  ['abovePct', '"Above" tips: pay at most (% over)'],
  ['offPct', 'Skip if the price is off the tip by (% or more)'],
  ['maxPerDay', 'Max tip buys a day'],
  ['maxOpen', 'Max open tip trades'],
  ['lossStop', 'Pause after losing (₹ in a day)'],
];

/** A portfolio without settings of its own starts from the ones saved before they were split. */
function readSettings(accountId: string): TipSettings {
  try {
    const saved = localStorage.getItem(`${SETTINGS_KEY}:${accountId}`) ?? localStorage.getItem(SETTINGS_KEY);
    // Settings saved before there were trailing modes only said whether to trail.
    const { trail, ...rest } = JSON.parse(saved ?? '{}') as Partial<TipSettings> & { trail?: boolean };
    return { ...DEFAULTS, ...(trail === false ? { trailMode: 'OFF' as const } : {}), ...rest };
  } catch {
    return DEFAULTS;
  }
}

const fmt2 = (n: number) => n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const field = { height: 34, padding: '0 10px', borderRadius: 8, backgroundColor: 'var(--bg-elevated)', color: 'var(--text-primary)', border: '1px solid var(--border-subtle)', width: '100%', minWidth: 0 } as const;
const button = { height: 34, padding: '0 14px', borderRadius: 8, border: '1px solid var(--border-subtle)', backgroundColor: 'var(--bg-elevated)', color: 'var(--text-primary)', fontSize: '0.8125rem' } as const;
const muted = { color: 'var(--text-muted)', fontSize: '0.8125rem' } as const;

const istDay = (at: string | number) => new Date(at).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

/** What this portfolio has done with tips, for the risk limits. */
async function tipActivity(accountId: string): Promise<TipActivity> {
  const [orders, report, positions] = await Promise.all([
    apiClient.listPaperOrders(accountId),
    apiClient.getPaperPerformance(accountId),
    apiClient.listPaperPositions(accountId),
  ]);
  const today = istDay(Date.now());
  const buys = orders.data.filter((o) => o.source === 'Pasted tip' && o.side === SetupDirection.BUY && o.status !== 'CANCELLED' && o.status !== 'REJECTED');
  const bought = new Set(buys.map((o) => o.symbol));
  const open = positions.data.filter((p) => p.quantity > 0 && bought.has(p.symbol));
  const unrealised = await Promise.all(open.map(async (p) => {
    const last = p.lastPrice ?? (await apiClient.getPaperQuote(p.symbol)).data.price;
    return (last - p.averagePrice) * p.quantity;
  }));
  const closed = report.data.trades.filter((t) => t.strategy === 'Pasted tip' && istDay(t.closedAt) === today);
  return {
    boughtToday: buys.filter((o) => istDay(o.createdAt) === today).length,
    openSymbols: [...new Set([...open.map((p) => p.symbol), ...buys.filter((o) => o.status === 'PENDING').map((o) => o.symbol)])],
    pnlToday: closed.reduce((total, t) => total + t.netPnl, 0) + unrealised.reduce((total, n) => total + n, 0),
  };
}

async function lookUp(tip: ParsedTip): Promise<Lookup> {
  const account = await tradingAccount();
  let symbol = tip.symbol;
  let price: number;
  let lotSize = 1;
  if (tip.strike && tip.optionType) {
    const quote = (await apiClient.getOptionQuote(tip.symbol, tip.strike, tip.optionType as OptionType, tip.expiry)).data;
    // The data source answers with the nearest strike it has, which is not the contract the tip named.
    if (!quote || !(quote.ltp > 0) || quote.strike !== tip.strike || (tip.expiry && quote.expiry !== tip.expiry)) {
      return { problem: `No live price for ${tip.symbol} ${tip.strike} ${tip.optionType}${tip.expiry ? ` expiring ${tip.expiry}` : ''}, so it cannot be traded.` };
    }
    symbol = `${tip.symbol}-${quote.expiry.replace(/-/g, '')}-${tip.strike}-${tip.optionType}`;
    price = quote.ltp;
    lotSize = quote.lotSize;
  } else {
    price = (await apiClient.getPaperQuote(symbol)).data.price;
  }
  const held = (await apiClient.listPaperPositions(account.id)).data.find((p) => p.symbol === symbol)?.quantity ?? 0;
  const activity = await tipActivity(account.id);
  return { symbol, price, lotSize, held, accountId: account.id, accountName: account.name, activity };
}

export default function TipsPage() {
  const [text, setText] = useState('');
  const [inbox, setInbox] = useState<InboxItem[]>([]);
  const [settings, setSettings] = useState<TipSettings>(DEFAULTS);
  const [book, setBook] = useState<{ id: string; name: string } | null>(null);
  const [stop, setStop] = useState('');
  const [target, setTarget] = useState('');
  const [atTipPrice, setAtTipPrice] = useState(false);
  /** "Above X" tips wait for X unless this is turned off. */
  const [waitAbove, setWaitAbove] = useState(true);
  const [lookup, setLookup] = useState<Lookup | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [placing, setPlacing] = useState(false);
  const [results, setResults] = useState<Array<Parameters<typeof tipScore>[0][number] & { accountId: string }>>([]);
  const [allPortfolios, setAllPortfolios] = useState(true);
  const [screenshot, setScreenshot] = useState<string | null>(null);

  const tip = useMemo(() => parseTip(text), [text]);
  const key = tip ? JSON.stringify([tip.symbol, tip.strike, tip.optionType, tip.expiry]) : '';

  async function loadResults() {
    const accounts = (await apiClient.listPaperAccounts()).data;
    setResults(await Promise.all(accounts.map(async (a) => {
      const [report, orders, positions] = await Promise.all([apiClient.getPaperPerformance(a.id), apiClient.listPaperOrders(a.id), apiClient.listPaperPositions(a.id)]);
      const fromTips = new Set(orders.data.filter((o) => o.source === 'Pasted tip').map((o) => o.symbol));
      const priced = await Promise.all(positions.data.filter((p) => p.quantity > 0 && fromTips.has(p.symbol)).map(async (p) => ({ ...p, last: p.lastPrice ?? (await apiClient.getPaperQuote(p.symbol)).data.price })));
      return { accountId: a.id, orders: orders.data, trades: report.data.trades, positions: priced };
    })));
  }

  useEffect(() => {
    try {
      // The first two entries of older versions were built-in examples, not tips anyone sent.
      const saved = JSON.parse(localStorage.getItem(INBOX_KEY) ?? '[]') as InboxItem[];
      setInbox(saved.filter((item) => item.id !== 't1' && item.id !== 't2'));
    } catch {
      // A damaged saved value leaves the defaults.
    }
    void loadResults().catch(() => {});
  }, []);

  // With part sales the final order target is the tip's last one, else its first.
  const stepping = settings.trailMode === 'TARGETS' || settings.trailMode === 'COST';
  const splits = Boolean(tip && bookAtOf(settings.book, tip.targets, stepping).length);

  useEffect(() => {
    setStop(tip?.stopLoss !== undefined ? String(tip.stopLoss) : '');
    const final = splits ? Math.max(...(tip?.targets ?? [])) : tip?.targets[0];
    setTarget(final !== undefined ? String(final) : '');
    setAtTipPrice(false);
    setMessage(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, splits]);

  // Bumped when the header switches portfolio, so holdings and the order follow it.
  const [portfolio, setPortfolio] = useState(0);
  useEffect(() => {
    const changed = () => setPortfolio((n) => n + 1);
    window.addEventListener('atp:accounts-changed', changed);
    return () => window.removeEventListener('atp:accounts-changed', changed);
  }, []);

  useEffect(() => {
    apiClient
      .listPaperAccounts()
      .then((res) => {
        const chosen = res.data.find((a) => a.id === localStorage.getItem('atp_active_paper_account')) ?? res.data[0];
        setBook(chosen ? { id: chosen.id, name: chosen.name } : null);
        setSettings(readSettings(chosen?.id ?? ''));
      })
      .catch(() => {});
  }, [portfolio]);

  // Bumped after an order, so holdings and the limits count it.
  const [placed, setPlaced] = useState(0);

  useEffect(() => {
    let alive = true;
    setLookup(null);
    if (!tip) return;
    // Wait for typing to settle before asking for a price.
    const timer = setTimeout(() => {
      lookUp(tip)
        .then((found) => alive && setLookup(found))
        .catch((err) => alive && setLookup({ problem: (err as Error).message }));
    }, 500);
    return () => { alive = false; clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, portfolio, placed]);

  function saveSettings(change: Partial<TipSettings>) {
    const next = { ...settings, ...change };
    setSettings(next);
    localStorage.setItem(book ? `${SETTINGS_KEY}:${book.id}` : SETTINGS_KEY, JSON.stringify(next));
  }

  function remember(outcome: string) {
    const item: InboxItem = {
      id: `tip-${Date.now()}`,
      text: text.trim(),
      createdAt: new Date().toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }),
      outcome,
    };
    const next = [item, ...inbox].slice(0, 50);
    setInbox(next);
    localStorage.setItem(INBOX_KEY, JSON.stringify(next));
  }

  const found = lookup && !('problem' in lookup) ? lookup : null;
  const moving = tip?.side === 'MOVE_STOP';
  const buying = !tip || tip.side === 'BUY';
  // A resting order is offered for shares and index options.
  const restable = Boolean(tip && found && buying && (!tip.strike || (PAPER_INDICES as readonly string[]).includes(tip.symbol)));
  const stopAllowed = restable && tip!.trigger && tip!.entry !== undefined && tip!.entry > found!.price;
  const useStop = stopAllowed && waitAbove;
  const limitAllowed = restable && !tip!.trigger && tip!.entry !== undefined && tip!.entry < found!.price;
  const useLimit = limitAllowed && atTipPrice;
  const price = found ? (useLimit || useStop ? tip!.entry! : found.price) : 0;
  const noStop = buying && settings.requireStop && !(Number(stop) > 0);
  const wanted = !found || moving ? 0 : !buying ? tipSellQuantity(found.held, tip?.sellPct ?? 100, found.lotSize) : settings.sizing === 'FIXED' ? Math.floor(settings.fixed) * found.lotSize : sizeTip(settings.amount, price, found.lotSize);
  const limited = found && tip && buying ? riskBlock(settings, tip, found.symbol, price, found.activity) : null;
  const refused = noStop ? 'This tip has no stop-loss. Enter one, or turn the rule off in the settings.' : limited;
  const quantity = refused ? 0 : wanted;
  const blocker = !found ? null : moving ? (found.held > 0 ? null : 'Nothing held in this symbol, so there is no stop-loss to move.') : refused ? refused : quantity > 0 ? null : buying
    ? settings.sizing === 'FIXED' ? 'Set how many to buy in the settings.' : `${found.lotSize > 1 ? 'One lot' : 'One share'} costs ₹${fmt2(price * found.lotSize)}, more than your amount per trade.`
    : found.held > 0 ? `${tip?.sellPct}% of ${found.held} is less than one lot, so no part can be sold.` : 'Nothing held in this symbol to sell.';
  // Part sales work on a market buy; a waiting order is sold whole.
  const bookAt = buying && !useLimit && !useStop && tip ? bookAtOf(settings.book, tip.targets, stepping).filter((s) => s.price < Number(target)) : [];
  const sales = bookAt.filter((s) => s.pct > 0);
  const protectedBuy = buying && Number(stop) > 0;

  async function moveStop() {
    if (!tip?.stopLoss || !found) return;
    setPlacing(true);
    setMessage(null);
    try {
      // The target stays as it was; the levels endpoint clears whatever it is not given.
      const orders = (await apiClient.listPaperOrders(found.accountId)).data;
      const lastBuy = orders
        .filter((o) => o.symbol === found.symbol && o.side === SetupDirection.BUY && o.status === 'FILLED')
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
        .pop();
      await apiClient.setPaperLevels(found.accountId, found.symbol, tip.stopLoss, lastBuy?.targetPrice ?? null);
      const summary = `Stop-loss of ${found.symbol} moved to ₹${fmt2(tip.stopLoss)}`;
      setMessage(summary);
      remember(summary);
    } catch (err) {
      setMessage(`Error: ${(err as Error).message}`);
    } finally {
      setPlacing(false);
    }
  }

  async function place() {
    if (!tip || !found || quantity <= 0) return;
    setPlacing(true);
    setMessage(null);
    try {
      const res = await submitOrderWithConfirm({
        accountId: found.accountId,
        symbol: found.symbol,
        side: buying ? SetupDirection.BUY : SetupDirection.SELL,
        // With a most-to-pay set, the triggered order is a limit that far above the tip's price.
        orderType: useLimit || (useStop && settings.abovePct > 0) ? 'LIMIT' : 'MARKET',
        quantity,
        requestedPrice: useStop && settings.abovePct > 0 ? Math.round(price * (1 + settings.abovePct / 100) * 20) / 20 : price,
        triggerPrice: useStop ? price : undefined,
        stopLoss: buying && Number(stop) > 0 ? Number(stop) : undefined,
        targetPrice: buying && Number(target) > 0 ? Number(target) : undefined,
        trailingSl: protectedBuy && settings.trailMode === 'AUTO',
        trailPct: protectedBuy && settings.trailMode === 'PERCENT' && settings.trailPct > 0 ? settings.trailPct : undefined,
        bookAt: bookAt.length ? bookAt : undefined,
        // Only a stepping mode or the automatic one lifts the stop at a target.
        trailRule: !bookAt.length ? undefined : settings.trailMode === 'COST' ? 'COST' : settings.trailMode === 'TARGETS' || settings.trailMode === 'AUTO' ? 'TARGETS' : 'NONE',
        clientOrderId: `tip-${found.symbol}-${Date.now()}`,
      });
      const summary = `${res.data.side} ${found.symbol} x${res.data.quantity} ${res.data.status} at ₹${fmt2(res.data.fillPrice ?? price)}`;
      setMessage(summary);
      remember(summary);
      setPlaced((n) => n + 1);
      void loadResults().catch(() => {});
    } catch (err) {
      setMessage(`Error: ${(err as Error).message}`);
    } finally {
      setPlacing(false);
    }
  }

  const score = tipScore(results.filter((r) => allPortfolios || r.accountId === book?.id));
  const total = score.realised + score.unrealised;
  const signed = (n: number) => `${n < 0 ? '-' : n > 0 ? '+' : ''}₹${fmt2(Math.abs(n))}`;
  const tone = (n: number) => ({ color: n < 0 ? 'var(--bearish)' : n > 0 ? 'var(--bullish)' : 'var(--text-primary)' });

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div>
        <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginBottom: 4 }}>Home &rsaquo; Trading tips</div>
        <h1 style={{ margin: 0, fontSize: '1.75rem', fontWeight: 500 }}>Trading tips</h1>
        <div style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)', marginTop: 4 }}>
          Paste a tip from Telegram or WhatsApp, check what was read, then place it as a paper order
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 16, alignItems: 'start' }}>
        <Card title="Paste a tip" subtitle="Nothing is traded until you place it">
          <div style={{ display: 'grid', gap: 12, fontSize: '0.8125rem' }}>
            <textarea aria-label="Tip text" rows={4} value={text} onChange={(e) => setText(e.target.value)} placeholder="e.g. BUY RELIANCE above 1340 SL 1315 TGT 1365/1390" style={{ ...field, height: 'auto', padding: 12 }} />

            {text.trim() && !tip && <div style={muted}>No buy, sale or new stop-loss with a symbol was found in this text.</div>}

            {tip && (
              <div style={{ padding: 12, borderRadius: 8, border: '1px solid var(--border-subtle)', display: 'grid', gap: 8 }} className="tabular-nums">
                <div style={{ fontWeight: 500 }}>
                  {moving ? 'MOVE STOP-LOSS' : tip.side} {tip.sellPct !== undefined && tip.sellPct < 100 ? `${tip.sellPct}% ` : ''}{tip.symbol} {tip.strike ? `${tip.strike} ${tip.optionType}` : 'shares'}{tip.expiry ? ` · expiry ${tip.expiry}` : ''}
                </div>
                <div style={{ color: 'var(--text-secondary)' }}>
                  {moving ? `New stop-loss ₹${fmt2(tip.stopLoss!)}; the target is kept` : <>Tip price {tip.entry === undefined ? 'not given' : `${tip.trigger ? 'above ' : ''}₹${fmt2(tip.entry)}`} · targets {tip.targets.join(' / ') || '—'}</>}
                </div>
                {!lookup && <div style={muted}>Reading the live price…</div>}
                {lookup && 'problem' in lookup && <div style={{ color: 'var(--bearish)' }}>{lookup.problem}</div>}
                {found && (
                  <>
                    <div>
                      Price now <strong>₹{fmt2(found.price)}</strong>
                      {buying ? ` · ${quantity} units, about ₹${fmt2(quantity * price)}` : ` · you hold ${found.held}${!moving && quantity > 0 ? `, selling ${quantity}` : ''}`} · in {found.accountName}
                    </div>
                    {tip.trigger && tip.entry !== undefined && found.price < tip.entry && !useStop && (
                      <div style={{ color: 'var(--bearish)' }}>The price has not reached ₹{fmt2(tip.entry)} yet. Placing now buys before the tip says to.</div>
                    )}
                    {stopAllowed && (
                      <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                        <input type="checkbox" checked={waitAbove} onChange={(e) => setWaitAbove(e.target.checked)} />
                        Wait until the price reaches ₹{fmt2(tip.entry!)}{settings.abovePct > 0 ? `, paying at most ${settings.abovePct}% over it` : ''} (stop order, today only)
                      </label>
                    )}
                    {limitAllowed && (
                      <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                        <input type="checkbox" checked={atTipPrice} onChange={(e) => setAtTipPrice(e.target.checked)} />
                        Wait for the tip price (limit order at ₹{fmt2(tip.entry!)}, today only)
                      </label>
                    )}
                    {buying && (
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}>
                        <label style={{ display: 'grid', gap: 4 }}><span>Stop-loss</span><input type="number" value={stop} onChange={(e) => setStop(e.target.value)} style={field} /></label>
                        <label style={{ display: 'grid', gap: 4 }}><span>Target</span><input type="number" value={target} onChange={(e) => setTarget(e.target.value)} style={field} /></label>
                      </div>
                    )}
                    {sales.length > 0 && (
                      <div style={muted}>Sells {sales.map((s) => `${s.pct}% at ₹${fmt2(s.price)}`).join(', ')} (in whole lots), the rest at the target.</div>
                    )}
                    {stepping && bookAt.length > 0 && (
                      <div style={muted}>
                        {settings.trailMode === 'COST' ? `Moves the stop to your cost at ₹${fmt2(bookAt[0].price)}.` : `Moves the stop up at ${bookAt.map((s) => `₹${fmt2(s.price)}`).join(', ')}.`}
                      </div>
                    )}
                    {blocker && <div style={{ color: 'var(--bearish)' }}>{blocker}</div>}
                  </>
                )}
              </div>
            )}

            {message && <div style={{ padding: '8px 12px', borderRadius: 8, border: '1px solid var(--border-strong)' }}>{message}</div>}

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {moving ? (
                <button type="button" style={button} disabled={placing || !found || found.held <= 0} onClick={() => void moveStop()}>{placing ? 'Saving…' : 'Move stop-loss'}</button>
              ) : (
                <button type="button" style={button} disabled={placing || quantity <= 0} onClick={() => void place()}>{placing ? 'Placing…' : 'Place paper order'}</button>
              )}
              <button type="button" style={button} disabled={!tip} onClick={() => { remember('Saved, not traded'); setText(''); }}>Save without trading</button>
            </div>

            <label style={{ display: 'grid', gap: 6, color: 'var(--text-secondary)', fontSize: '0.75rem' }}>
              Screenshot to read from while you type (the text in it is not read for you)
              <input type="file" accept="image/*" onChange={(e) => { const file = e.target.files?.[0]; if (file) setScreenshot(URL.createObjectURL(file)); }} />
            </label>
            {screenshot && <img src={screenshot} alt="Tip screenshot" style={{ maxHeight: 220, maxWidth: '100%', borderRadius: 8, objectFit: 'contain' }} />}
          </div>
        </Card>

        <div style={{ display: 'grid', gap: 16 }}>
          <Card title="Settings for tips" subtitle={`${book ? `For ${book.name}; ` : ''}saved on this browser`}>
            <div style={{ display: 'grid', gap: 12, fontSize: '0.8125rem' }}>
              <label style={{ display: 'grid', gap: 4 }}>
                <span>How many to buy</span>
                <select value={settings.sizing} onChange={(e) => saveSettings({ sizing: e.target.value as TipSettings['sizing'] })} style={field}>
                  <option value="AMOUNT">As many as the amount buys</option>
                  <option value="FIXED">A fixed number each time</option>
                </select>
              </label>
              {settings.sizing === 'AMOUNT' ? (
                <label style={{ display: 'grid', gap: 4 }}>
                  <span>Amount per trade (₹)</span>
                  <input type="number" min={1000} step={1000} value={settings.amount} onChange={(e) => saveSettings({ amount: Math.max(0, Number(e.target.value)) })} style={field} />
                </label>
              ) : (
                <label style={{ display: 'grid', gap: 4 }}>
                  <span>Lots (contracts) or shares per trade</span>
                  <input type="number" min={1} step={1} value={settings.fixed} onChange={(e) => saveSettings({ fixed: Math.max(0, Math.floor(Number(e.target.value))) })} style={field} />
                </label>
              )}
              <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <input type="checkbox" checked={settings.requireStop} onChange={(e) => saveSettings({ requireStop: e.target.checked })} />
                Do not buy a tip without a stop-loss
              </label>
              <label style={{ display: 'grid', gap: 4 }}>
                <span>Trailing stop-loss</span>
                <select value={settings.trailMode} onChange={(e) => saveSettings({ trailMode: e.target.value as TipSettings['trailMode'] })} style={field}>
                  {TRAIL_MODES.map(([mode, label]) => <option key={mode} value={mode}>{label}</option>)}
                </select>
                <span style={muted}>{TRAIL_MODES.find(([mode]) => mode === settings.trailMode)?.[2]}</span>
              </label>
              {settings.trailMode === 'PERCENT' && (
                <label style={{ display: 'grid', gap: 4 }}>
                  <span>Percent below the best price</span>
                  <input type="number" min={0.5} max={50} step={0.5} value={settings.trailPct || ''} onChange={(e) => saveSettings({ trailPct: Math.min(50, Math.max(0, Number(e.target.value))) })} style={field} />
                </label>
              )}
              <label style={{ display: 'grid', gap: 4 }}>
                <span>Sell part at earlier targets (%)</span>
                <input placeholder="e.g. 50 or 50, 25" value={settings.book} onChange={(e) => saveSettings({ book: e.target.value.replace(/[^0-9, ]/g, '') })} style={field} />
                <span style={muted}>Shares and index options, on market buys. Empty sells nothing early.</span>
              </label>
              <details>
                <summary style={{ cursor: 'pointer' }}>Risk limits</summary>
                <div style={{ display: 'grid', gap: 8, marginTop: 8 }}>
                  {LIMIT_FIELDS.map(([name, label]) => (
                    <label key={name} style={{ display: 'grid', gap: 4 }}>
                      <span>{label}</span>
                      <input type="number" min={0} placeholder="no limit" value={settings[name] || ''} onChange={(e) => saveSettings({ [name]: Math.max(0, Number(e.target.value)) })} style={field} />
                    </label>
                  ))}
                  <span style={muted}>Checked when you place a buy, not again when a waiting order fills. Empty means no limit.</span>
                </div>
              </details>
            </div>
          </Card>
          <Card title="How your tips did" subtitle="Trades opened from a pasted tip, from first buy until all sold">
            <div style={{ fontSize: '0.8125rem', display: 'grid', gap: 6 }} className="tabular-nums">
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {([[true, 'All portfolios'], [false, book?.name ?? 'This portfolio']] as Array<[boolean, string]>).map(([all, label]) => (
                  <button key={String(all)} type="button" aria-pressed={allPortfolios === all} onClick={() => setAllPortfolios(all)} style={{ ...button, borderColor: allPortfolios === all ? 'var(--text-primary)' : 'var(--border-subtle)' }}>{label}</button>
                ))}
              </div>
              {score.closed + score.open === 0 && score.realised === 0 ? (
                <div style={muted}>No tip has been traded yet.</div>
              ) : (
                <>
                  <div style={{ fontSize: '1.25rem', fontWeight: 500, ...tone(total) }}>{signed(total)}</div>
                  <div>Realised <span style={tone(score.realised)}>{signed(score.realised)}</span> · open <span style={tone(score.unrealised)}>{signed(score.unrealised)}</span></div>
                  <div>{score.closed} closed · {score.wins} won · {score.closed - score.wins} lost{score.closed ? ` · win rate ${Math.round((score.wins / score.closed) * 100)}%` : ''}</div>
                  <div>{score.open} open{score.avgReturn === null ? '' : ` · average return ${score.avgReturn > 0 ? '+' : ''}${score.avgReturn}% a closed trade`}</div>
                </>
              )}
              <Link href="/holdings" style={{ color: 'var(--text-primary)', textDecoration: 'underline' }}>Open and waiting trades</Link>
              <Link href="/performance" style={{ color: 'var(--text-primary)', textDecoration: 'underline' }}>Full performance</Link>
            </div>
          </Card>
        </div>
      </div>

      {book && <WaitingOrders accountId={book.id} refresh={placed} onChange={() => { setPlaced((n) => n + 1); void loadResults().catch(() => {}); }} />}

      <Card title="Inbox" subtitle="Tips you have placed or saved. Pick one to read it again.">
        {inbox.length === 0 ? (
          <div style={muted}>Nothing yet.</div>
        ) : (
          <div style={{ display: 'grid', gap: 8 }}>
            {inbox.map((item) => (
              <button key={item.id} type="button" onClick={() => setText(item.text)} style={{ ...button, height: 'auto', padding: 10, textAlign: 'left', display: 'grid', gap: 4 }}>
                <span>{item.text}</span>
                <span style={muted}>{item.createdAt}{item.outcome ? ` · ${item.outcome}` : ''}</span>
              </button>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
