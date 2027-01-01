'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { IndexDeskSettings, SetupDirection, ZthScanRowDto, indexDeskEntry, indexDeskLevels } from '@atp/types';
import { Card, ErrorState, LoadingState } from '../../components/ui/Primitives';
import { Approvals } from '../../components/Approvals';
import { useLiveMarket } from '../../components/AppShell';
import { apiClient, submitOrderWithConfirm } from '../../lib/api';
import { Book, loadBook } from '../../lib/book';
import { dayPnl } from '../../lib/day-pnl';
import { inPeriod, stats } from '../../lib/performance';

const SOURCE = 'AI - ZTH';
type Tab = 'DESK' | 'SCANS' | 'HISTORY' | 'SETTINGS' | 'RULES';
type Scan = Awaited<ReturnType<typeof apiClient.scanZth>>['data'];
type Index = Scan['indices'][number];

const TABS: Array<[Tab, string]> = [['DESK', 'Live desk'], ['SCANS', 'Scans'], ['HISTORY', 'Trade history'], ['SETTINGS', 'Settings'], ['RULES', 'Rules']];

const fmt2 = (n: number) => n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const money = (n: number) => `${n < 0 ? '-' : ''}₹${fmt2(Math.abs(n))}`;
const signed = (n: number) => `${n > 0 ? '+' : ''}${money(n)}`;
const price = (n: number | null | undefined) => (n === undefined || n === null ? '—' : money(n));
const tone = (n: number) => (n > 0 ? 'var(--bullish)' : n < 0 ? 'var(--bearish)' : 'var(--text-primary)');
const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
const words = (code: string) => code.replace(/_/g, ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase());

const button = { height: 32, padding: '0 12px', borderRadius: 8, border: '1px solid var(--border-subtle)', backgroundColor: 'var(--bg-elevated)', color: 'var(--text-primary)', fontSize: '0.8125rem' } as const;
const chip = (on: boolean) => ({ ...button, borderColor: on ? 'var(--border-strong)' : 'var(--border-subtle)', backgroundColor: on ? 'var(--bg-elevated)' : 'transparent', color: on ? 'var(--text-primary)' : 'var(--text-secondary)' }) as const;
const table = { width: '100%', borderCollapse: 'collapse', fontSize: '0.8125rem', whiteSpace: 'nowrap' } as const;
const line = { borderBottom: '1px solid var(--border-subtle)' } as const;
const cell = (right = true) => ({ padding: 8, textAlign: right ? 'right' : 'left' }) as const;
const muted = { color: 'var(--text-muted)', fontSize: '0.8125rem' } as const;
const row = { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' } as const;
const grid = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12 } as const;

function Tile({ label, value, note, color }: { label: string; value: string; note?: string; color?: string }) {
  return (
    <div style={{ padding: 16, borderRadius: 12, backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}>
      <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>{label}</div>
      <div style={{ fontSize: '1.375rem', fontWeight: 500, color }}>{value}</div>
      {note && <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{note}</div>}
    </div>
  );
}

/** The option price with the stop and target from the portfolio's settings. */
function withLevels(c: NonNullable<Index['candidate']>, module: string, desk?: IndexDeskSettings, entry = c.ltp) {
  if (!desk) return c;
  const levels = indexDeskLevels(entry, module, desk);
  return { ...c, sl: levels.stopLoss, t1: levels.targetPrice };
}

function Table({ columns, empty, children }: { columns: Array<[string, boolean?]>; empty: string | null; children: React.ReactNode }) {
  if (empty) return <div style={muted}>{empty}</div>;
  return (
    <div style={{ overflowX: 'auto' }}>
      <table style={table} className="tabular-nums">
        <thead>
          <tr style={{ ...line, color: 'var(--text-secondary)' }}>
            {columns.map(([label, left]) => <th key={label} style={cell(!left)}>{label}</th>)}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

const MODES: Array<[IndexDeskSettings['mode'], string]> = [['MANUAL', 'I place each buy'], ['ASK', 'Ask me, then buy'], ['AUTO', 'Buy automatically']];
const MODE_NOTE = { MANUAL: 'You place each buy yourself', ASK: 'The server asks before it buys', AUTO: 'The server buys confirmed setups' };
const MODULES: Array<[string, string]> = [
  ['SQUEEZE', 'Writer squeeze breakout'],
  ['TRAP', 'Reversal at the max pain wall'],
  ['GAMMA', 'Afternoon breakout (higher risk)'],
];
const NUMBERS: Array<[Exclude<keyof IndexDeskSettings, 'mode' | 'indices' | 'modules' | 'expiryDayTrades'>, string]> = [
  ['amountPerTrade', 'Amount per trade (₹)'],
  ['capitalCap', 'Capital cap (₹, 0 = none)'],
  ['maxTradesPerDay', 'Most trades a day'],
  ['stopPct', 'Stop-loss below price (%)'],
  ['trapStopPct', 'Stop-loss for wall reversal (%, 0 = same)'],
  ['targetPct', 'Target above price (%)'],
  ['t1SellPct', 'Sell at T1 (% of lots, 0 = hold)'],
  ['t2SellPct', 'Sell at T2 (% of lots, 0 = hold)'],
  ['lossStop', 'Stop after losing (₹, 0 = never)'],
  ['capitalFloor', 'Keep this much cash (₹, 0 = none)'],
  ['expiryDayMaxLots', 'Most lots on expiry day (0 = no cap)'],
];

function DeskSettings({ saved, busy, onSave }: { saved: IndexDeskSettings; busy: boolean; onSave: (next: IndexDeskSettings) => void }) {
  const [draft, setDraft] = useState(saved);
  const field = { ...button, width: 190 };
  return (
    <Card title="Desk settings" subtitle="For this portfolio. No real orders are sent.">
      <form style={{ display: 'grid', gap: 14, fontSize: '0.8125rem' }} onSubmit={(e) => { e.preventDefault(); onSave(draft); }}>
        <label style={{ display: 'grid', gap: 4, justifyItems: 'start' }}>Buying
          <select style={field} value={draft.mode} onChange={(e) => setDraft({ ...draft, mode: e.target.value as IndexDeskSettings['mode'] })}>
            {MODES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <div style={row}>
          {NUMBERS.map(([key, label]) => (
            <label key={key} style={{ display: 'grid', gap: 4 }}>{label}
              <input type="number" min={0} style={field} value={draft[key]} onChange={(e) => setDraft({ ...draft, [key]: Number(e.target.value) })} />
            </label>
          ))}
        </div>
        <div style={row}>
          {['NIFTY', 'BANKNIFTY'].map((name) => (
            <label key={name} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <input
                type="checkbox"
                checked={draft.indices.includes(name)}
                onChange={(e) => setDraft({ ...draft, indices: e.target.checked ? [...draft.indices, name] : draft.indices.filter((i) => i !== name) })}
              />
              {name}
            </label>
          ))}
        </div>
        <div style={row}>
          <span style={muted}>Automatic buying uses</span>
          {MODULES.map(([key, label]) => (
            <label key={key} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <input
                type="checkbox"
                checked={draft.modules.includes(key)}
                onChange={(e) => setDraft({ ...draft, modules: e.target.checked ? [...draft.modules, key] : draft.modules.filter((m) => m !== key) })}
              />
              {label}
            </label>
          ))}
        </div>
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <input type="checkbox" checked={draft.expiryDayTrades} onChange={(e) => setDraft({ ...draft, expiryDayTrades: e.target.checked })} />
          Buy contracts that expire today (higher risk)
        </label>
        <div style={muted}>T1 is a third and T2 two thirds of the way to the target. Only whole lots are sold. After T1 the stop moves to your buy price, after T2 to T1.</div>
        <div><button type="submit" style={button} disabled={busy}>Save settings</button></div>
        <div style={muted}>Automatic and ask-first buying check for setups every 3 minutes, between 09:20 and 14:40 IST, on live NSE prices only. &ldquo;Stop all auto buying&rdquo; on AI Radar stops them too.</div>
      </form>
    </Card>
  );
}

/** A setup other than the squeeze, with its own price to buy at. */
function OtherSetup({ underlying, other, desk, busy, onBuy }: { underlying: string; other: NonNullable<Index['others']>[number]; desk?: IndexDeskSettings; busy: boolean; onBuy: (at?: number) => void }) {
  const [at, setAt] = useState('');
  const wanted = Number(at) > 0 ? Number(at) : undefined;
  const o = withLevels(other.candidate, other.module, desk, wanted);
  return (
    <div style={{ ...row, justifyContent: 'space-between', paddingTop: 8, borderTop: '1px solid var(--border-subtle)' }}>
      <span>
        <span style={{ color: 'var(--bullish)' }}>{o.strategy}</span>: {o.strike} {o.optionType} at {money(o.ltp)}
        <span style={muted}> · stop {money(o.sl)} · target {money(o.t1)}</span>
      </span>
      <label style={row}>Buy at ₹
        <input aria-label={`${underlying} ${o.strike} ${o.optionType} buy at price`} type="number" min={0} step="0.05" placeholder="now" value={at} onChange={(e) => setAt(e.target.value)} style={{ ...button, width: 90 }} />
      </label>
      <button type="button" style={button} disabled={busy} onClick={() => onBuy(wanted)}>
        {wanted && wanted !== o.ltp ? `Wait for ${money(wanted)}` : `Paper buy ${o.strike} ${o.optionType}`}
      </button>
    </div>
  );
}

function IndexCard({ index, desk, busy, onBuy }: { index: Index; desk?: IndexDeskSettings; busy: boolean; onBuy: (lots: number, module: string, candidate: NonNullable<Index['candidate']>, at?: number) => void }) {
  const [lots, setLots] = useState(1);
  const [at, setAt] = useState('');
  const wanted = Number(at) > 0 ? Number(at) : undefined;
  const c = index.candidate && withLevels(index.candidate, 'SQUEEZE', desk, wanted);
  const confirmed = index.status === 'SQUEEZE_CONFIRMED';
  return (
    <Card title={index.underlying} subtitle={`Spot ${money(index.spot)} · VWAP ${price(index.vwap)} · PCR ${index.pcr ?? '—'} · Max pain ${index.maxPain ?? '—'}`}>
      <div style={{ display: 'grid', gap: 10, fontSize: '0.8125rem' }} className="tabular-nums">
        <div style={{ color: confirmed ? 'var(--bullish)' : 'var(--warning)' }}>
          {confirmed ? `Setup confirmed: ${index.reason}` : `No confirmed setup: ${words(index.reason)}`}
        </div>
        {!c ? (
          <div style={muted}>No contract price is available right now.</div>
        ) : (
          <>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', fontSize: '1rem', fontWeight: 500 }}>
              <span>{c.strike} {c.optionType} <span style={muted}>expiry {c.expiry}</span></span>
              <span>{money(c.ltp)}</span>
            </div>
            <div style={row}>
              <span style={{ color: 'var(--bearish)' }}>Stop-loss {money(c.sl)}</span>
              <span style={{ color: 'var(--bullish)' }}>Target {money(c.t1)}</span>
            </div>
            <div style={{ ...row, justifyContent: 'space-between' }}>
              <label style={row}>Lots
                <input aria-label={`${index.underlying} lots`} type="number" min={1} max={20} value={lots} onChange={(e) => setLots(Math.min(20, Math.max(1, Math.floor(Number(e.target.value)) || 1)))} style={{ ...button, width: 70 }} />
                <span style={muted}>{lots * c.lotSize} qty · about {money((wanted ?? c.ltp) * c.lotSize * lots)}</span>
              </label>
              <label style={row}>Buy at ₹
                <input aria-label={`${index.underlying} buy at price`} type="number" min={0} step="0.05" placeholder="now" value={at} onChange={(e) => setAt(e.target.value)} style={{ ...button, width: 90 }} />
              </label>
              <button type="button" style={button} disabled={busy} onClick={() => onBuy(lots, 'SQUEEZE', index.candidate!, wanted)}>
                {wanted && wanted !== c.ltp ? `Wait for ${money(wanted)}` : confirmed ? 'Paper buy' : 'Paper buy anyway'}
              </button>
            </div>
          </>
        )}
        {(index.others ?? []).map((other) => (
          <OtherSetup key={other.module} underlying={index.underlying} other={other} desk={desk} busy={busy} onBuy={(price) => onBuy(lots, other.module, other.candidate, price)} />
        ))}
      </div>
    </Card>
  );
}

export default function AiZthPage() {
  const { overview } = useLiveMarket();
  const [tab, setTab] = useState<Tab>('DESK');
  const [scan, setScan] = useState<Scan | null>(null);
  const [history, setHistory] = useState<ZthScanRowDto[]>([]);
  const [book, setBook] = useState<Book | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [approvals, setApprovals] = useState(0);
  const [cmp, setCmp] = useState<Record<string, number>>({});
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [scanRes, accRes] = await Promise.all([apiClient.scanZth(), apiClient.listPaperAccounts()]);
      setScan(scanRes.data);
      const saved = window.localStorage.getItem('atp_active_paper_account');
      const account = accRes.data.find((a) => a.id === saved) ?? accRes.data[0];
      const next = account ? await loadBook(account) : null;
      setBook(next);
      const waitingOn = [...new Set((next?.orders ?? []).filter((o) => o.source === SOURCE && o.status === 'PENDING').map((o) => o.symbol))];
      const quotes = await Promise.all(waitingOn.map((s) => apiClient.getPaperQuote(s).then((r) => [s, r.data.price] as const).catch(() => null)));
      setCmp(Object.fromEntries(quotes.flatMap((q) => (q ? [q] : []))));
      // Only the desk's own buys: other auto-trade approvals are for AI Radar.
      setApprovals(account ? (await apiClient.listPaperProposals(account.id)).data.filter((p) => /-(CE|PE)$/.test(p.symbol)).length : 0);
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), 10_000);
    return () => clearInterval(timer);
  }, [load]);

  useEffect(() => {
    if (tab !== 'SCANS') return;
    const read = () => void apiClient.getZthHistory().then((res) => setHistory(res.data)).catch(() => {});
    read();
    const timer = setInterval(read, 30_000);
    return () => clearInterval(timer);
  }, [tab]);

  async function buy(index: Index, lots: number, module: string, candidate: NonNullable<Index['candidate']>, at?: number) {
    if (!book) return;
    const entry = indexDeskEntry(candidate.ltp, at);
    const c = withLevels(candidate, module, book.account.indexDesk, entry.requestedPrice);
    setBusy(true);
    setMessage(null);
    try {
      const symbol = `${index.underlying}-${c.expiry.replace(/-/g, '')}-${c.strike}-${c.optionType}`;
      const res = await submitOrderWithConfirm({
        accountId: book.account.id,
        symbol,
        side: SetupDirection.BUY,
        ...entry,
        quantity: lots * c.lotSize,
        stopLoss: c.sl,
        targetPrice: c.t1,
        trailingSl: true,
        clientOrderId: `zth-${symbol}-${Date.now()}`,
      });
      setMessage(res.data.status === 'PENDING'
        ? `Waiting to buy ${symbol} x${res.data.quantity} at ${money(entry.requestedPrice)}.`
        : `${res.data.status}: ${symbol} x${res.data.quantity} at ${money(res.data.fillPrice ?? c.ltp)}`);
      await load();
    } catch (err) {
      setMessage(`Error: ${(err as Error).message}`);
    } finally {
      setBusy(false);
    }
  }

  async function run(action: () => Promise<string>) {
    setBusy(true);
    setMessage(null);
    try {
      const done = await action();
      await load();
      setMessage(done);
    } catch (err) {
      setMessage(`Error: ${(err as Error).message}`);
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <LoadingState label="Loading AI - ZTH" />;

  const orders = book?.orders ?? [];
  const sourceOf = (symbol: string) => orders.find((o) => o.symbol === symbol && o.side === 'BUY' && o.status === 'FILLED')?.source;
  const open = (book?.rows ?? []).filter((r) => sourceOf(r.symbol) === SOURCE);
  const closed = (book?.closed ?? []).filter((t) => t.strategy === SOURCE);
  const closedToday = inPeriod(closed, 'TODAY');
  const waiting = orders.filter((o) => o.source === SOURCE && o.side === 'BUY' && o.status === 'PENDING');
  const all = stats(closed);
  const invested = open.reduce((total, r) => total + r.invested, 0);
  const openPnl = open.reduce((total, r) => total + r.pnl, 0);
  const symbols = new Set([...open.map((r) => r.symbol), ...closed.map((t) => t.symbol)]);
  const today = dayPnl(
    orders.filter((o) => symbols.has(o.symbol)),
    (symbol) => open.find((r) => r.symbol === symbol)?.price,
    (symbol) => {
      const quote = overview?.stocks?.find((s) => s.symbol.toUpperCase() === symbol);
      return quote ? quote.lastPrice / (1 + quote.changePercent / 100) : undefined;
    },
  );

  const day = (iso: string) => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const inRange = closed.filter((t) => (!from || day(t.closedAt) >= from) && (!to || day(t.closedAt) <= to));
  const ranged = stats(inRange);
  const todayKey = day(new Date().toISOString());
  const scansToday = history.filter((h) => day(h.barTime) === todayKey);
  const skipped = [...scansToday.filter((h) => !h.signal).reduce((m, h) => m.set(h.reason, (m.get(h.reason) ?? 0) + 1), new Map<string, number>())].sort((a, b) => b[1] - a[1]);
  const boughtToday = orders.filter((o) => o.source === SOURCE && o.side === 'BUY' && o.status === 'FILLED' && day(o.createdAt) === todayKey).length;

  const trades = (list: typeof closed, empty: string) => (
    <Table columns={[['Contract', true], ['Qty'], ['Closed', true], ['Entry'], ['Exit'], ['Reason', true], ['Net P&L']]} empty={list.length ? null : empty}>
      {[...list].reverse().map((t, i) => (
        <tr key={`${t.symbol}-${t.closedAt}-${i}`} style={line}>
          <td style={{ ...cell(false), fontWeight: 500 }}>{t.symbol}</td>
          <td style={cell()}>{t.quantity}</td>
          <td style={cell(false)}>{when(t.closedAt)}</td>
          <td style={cell()}>{money(t.entryPrice)}</td>
          <td style={cell()}>{money(t.exitPrice)}</td>
          <td style={cell(false)}>{t.exit}</td>
          <td style={{ ...cell(), color: tone(t.netPnl), fontWeight: 500 }}>{signed(t.netPnl)}</td>
        </tr>
      ))}
    </Table>
  );

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div>
        <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginBottom: 4 }}>Home &rsaquo; AI - ZTH</div>
        <h1 style={{ margin: 0, fontSize: '1.75rem', fontWeight: 500 }}>AI - ZTH</h1>
        <div style={{ fontSize: '0.8125rem', color: scan?.windowOpen ? 'var(--bullish)' : 'var(--text-secondary)', marginTop: 4 }}>
          NIFTY and BANKNIFTY option buys · {scan?.windowOpen ? 'Scan window open (09:20–14:40 IST)' : 'Outside the 09:20–14:40 IST scan window'} · {MODE_NOTE[book?.account.indexDesk?.mode ?? 'MANUAL']}
        </div>
      </div>

      {message && <div role="status" style={{ padding: '10px 12px', borderRadius: 8, border: '1px solid var(--border-strong)', fontSize: '0.8125rem' }}>{message}</div>}
      {error && <ErrorState message={error} />}

      {book && (
        <div style={grid} className="tabular-nums">
          <Tile label="Available balance" value={money(book.account.cashBalance)} note={`${book.account.name} · invested here ${money(invested)}`} />
          <Tile label="Total P&L" value={signed(all.netPnl + openPnl)} color={tone(all.netPnl + openPnl)} note={`Closed ${signed(all.netPnl)} · open ${signed(openPnl)}`} />
          <Tile label="Today's P&L" value={signed(today.amount)} color={tone(today.amount)} note={`${closedToday.length} closed today`} />
          <Tile label="Waiting" value={String(approvals + waiting.length)} note={`${approvals} to approve · ${waiting.length} for a price`} />
          <Tile label="Win rate" value={all.trades ? `${all.winRate.toFixed(1)}%` : '—'} note={`${all.wins}W / ${all.losses}L · profit factor ${all.profitFactor === null ? '—' : all.profitFactor.toFixed(2)}`} />
        </div>
      )}
      {!book && <div style={muted}>Create a portfolio in <Link href="/portfolios" style={{ color: 'var(--text-primary)', textDecoration: 'underline' }}>Portfolios</Link> to trade here.</div>}

      <div style={row}>
        {TABS.map(([key, label]) => (
          <button key={key} type="button" aria-pressed={tab === key} style={chip(tab === key)} onClick={() => setTab(key)}>{label}</button>
        ))}
      </div>

      {tab === 'DESK' && (
        <>
          {book && <Approvals accountId={book.account.id} busy={busy} run={run} />}
          {waiting.length > 0 && (
            <Card title={`Waiting for price (${waiting.length})`} subtitle="Bought by the server when the price arrives, even with this page closed. Good for today only.">
              <Table columns={[['Contract', true], ['Qty'], ['Buy when', true], ['Price now'], ['Stop-loss'], ['Target'], ['']]} empty={null}>
                {waiting.map((o) => (
                  <tr key={o.id} style={line}>
                    <td style={{ ...cell(false), fontWeight: 500 }}>{o.symbol}</td>
                    <td style={cell()}>{o.quantity}</td>
                    <td style={cell(false)}>{o.triggerPrice ? `Rises to ${money(o.triggerPrice)}` : `Falls to ${money(o.requestedPrice)}`}</td>
                    <td style={cell()}>{price(cmp[o.symbol])}</td>
                    <td style={cell()}>{price(o.stopLoss)}</td>
                    <td style={cell()}>{price(o.targetPrice)}</td>
                    <td style={cell()}>
                      <button type="button" style={button} disabled={busy} onClick={() => void run(async () => { await apiClient.cancelPaperOrder(o.id); return `Cancelled the wait for ${o.symbol}.`; })}>Cancel</button>
                    </td>
                  </tr>
                ))}
              </Table>
            </Card>
          )}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 16 }}>
            {(scan?.indices ?? []).map((index) => <IndexCard key={index.underlying} index={index} desk={book?.account.indexDesk} busy={busy || !book} onBuy={(lots, module, candidate, at) => void buy(index, lots, module, candidate, at)} />)}
          </div>
          <Card title={`Open positions (${open.length})`} subtitle="Stop-loss and target are watched by the server">
            <Table columns={[['Contract', true], ['Qty'], ['Buy price'], ['Price now'], ['Stop-loss'], ['Target'], ['Open P&L']]} empty={open.length ? null : 'No position from this desk is open.'}>
              {open.map((r) => (
                <tr key={r.symbol} style={line}>
                  <td style={{ ...cell(false), fontWeight: 500 }}>{r.symbol}</td>
                  <td style={cell()}>{r.quantity}</td>
                  <td style={cell()}>{money(r.average)}</td>
                  <td style={cell()}>{price(r.price)}</td>
                  <td style={cell()}>{price(r.stop)}</td>
                  <td style={cell()}>{price(r.target)}</td>
                  <td style={{ ...cell(), color: tone(r.pnl), fontWeight: 500 }}>{r.price === undefined ? '—' : signed(r.pnl)}</td>
                </tr>
              ))}
            </Table>
            <div style={{ marginTop: 12, fontSize: '0.8125rem' }}><Link href="/holdings" style={{ color: 'var(--text-primary)', textDecoration: 'underline' }}>Sell a position in Holdings</Link></div>
          </Card>
          <Card title={`Closed today (${closedToday.length})`}>{trades(closedToday, 'Nothing closed today.')}</Card>
        </>
      )}

      {tab === 'SCANS' && (
        <>
        <div style={grid} className="tabular-nums">
          <Tile label="Bars checked today" value={String(scansToday.length)} note="5-minute bars, both indices" />
          <Tile label="With a setup" value={String(scansToday.filter((h) => h.signal).length)} />
          <Tile label="Bought today" value={String(boughtToday)} note="In this portfolio" />
        </div>
        <Card title="Why bars were skipped today">
          <Table columns={[['Reason', true], ['Bars']]} empty={skipped.length ? null : 'Nothing skipped yet today.'}>
            {skipped.map(([reason, count]) => (
              <tr key={reason} style={line}>
                <td style={cell(false)}>{words(reason)}</td>
                <td style={cell()}>{count}</td>
              </tr>
            ))}
          </Table>
        </Card>
        <Card title="Latest scan" subtitle={scan ? `Checked ${when(scan.evaluatedAt)}` : undefined}>
          <Table columns={[['Index', true], ['Result', true], ['Why', true], ['Last bar', true]]} empty={scan?.scans.length ? null : 'No scan result yet.'}>
            {(scan?.scans ?? []).map((s) => (
              <tr key={s.symbol} style={line}>
                <td style={{ ...cell(false), fontWeight: 500 }}>{s.symbol}</td>
                <td style={{ ...cell(false), color: s.status === 'READY' ? 'var(--bullish)' : 'var(--warning)' }}>{words(s.status)}</td>
                <td style={cell(false)}>{words(s.reason)}</td>
                <td style={cell(false)}>{when(s.barTime)}</td>
              </tr>
            ))}
          </Table>
        </Card>
        <Card title={`Scan history (${history.filter((h) => h.signal).length} with a signal)`} subtitle="One row a 5-minute bar, kept for 30 days. Recorded while the server is running.">
          <div style={{ maxHeight: 420, overflowY: 'auto' }}>
            <Table columns={[['Bar', true], ['Index', true], ['Result', true], ['Why', true], ['Spot'], ['PCR']]} empty={history.length ? null : 'Nothing recorded yet. Rows appear during the 09:20–14:40 IST window.'}>
              {history.map((h) => (
                <tr key={`${h.underlying}-${h.barTime}`} style={line}>
                  <td style={cell(false)}>{when(h.barTime)}</td>
                  <td style={{ ...cell(false), fontWeight: 500 }}>{h.underlying}</td>
                  <td style={{ ...cell(false), color: h.signal ? 'var(--bullish)' : 'var(--text-secondary)' }}>{h.signal ? 'Signal' : 'No setup'}</td>
                  <td style={cell(false)}>{h.signal ? h.reason : words(h.reason)}</td>
                  <td style={cell()}>{money(h.spot)}</td>
                  <td style={cell()}>{h.pcr ?? '—'}</td>
                </tr>
              ))}
            </Table>
          </div>
        </Card>
        </>
      )}

      {tab === 'HISTORY' && (
        <Card title={`Closed trades (${inRange.length})`} subtitle={`${signed(ranged.netPnl)} after ${money(ranged.charges)} charges`}>
          <div style={{ ...row, marginBottom: 12, fontSize: '0.8125rem' }}>
            <label style={row}>From <input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} style={button} /></label>
            <label style={row}>To <input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} style={button} /></label>
            {(from || to) && <button type="button" style={button} onClick={() => { setFrom(''); setTo(''); }}>All dates</button>}
          </div>
          {trades(inRange, closed.length ? 'No trade closed in these dates.' : 'No closed trades from this desk yet.')}
        </Card>
      )}

      {tab === 'SETTINGS' && book?.account.indexDesk && (
        <DeskSettings
          key={book.account.id}
          saved={book.account.indexDesk}
          busy={busy}
          onSave={(next) => void run(async () => {
            await apiClient.setIndexDesk(book.account.id, next);
            return 'Desk settings saved.';
          })}
        />
      )}

      {tab === 'RULES' && (
        <Card title="How a setup is picked" subtitle="The signal rules are fixed; amounts and levels are in Settings">
          <ul style={{ margin: 0, paddingLeft: 18, display: 'grid', gap: 6, fontSize: '0.8125rem' }}>
            <li>Scans run between 09:20 and 14:40 IST on NIFTY and BANKNIFTY.</li>
            <li>A call setup needs the index at or above its VWAP with put-call ratio 1.05 or higher.</li>
            <li>A put setup needs the index at or below its VWAP with put-call ratio 0.88 or lower.</li>
            <li>Reversal at the wall: price 0.5% or more from max pain and 0.3% or more from VWAP on the same side, and the last closed bar turns back.</li>
            <li>Afternoon breakout: from 12:45, a close outside the previous hour when that hour was no wider than 0.35%.</li>
            <li>Automatic buying uses only the setups ticked in Settings; the last two are off until you tick them.</li>
            <li>The contract is one strike out of the money on the nearest expiry.</li>
            <li>Stop-loss is {book?.account.indexDesk?.stopPct ?? 35}% below the option price ({book?.account.indexDesk?.trapStopPct || (book?.account.indexDesk?.stopPct ?? 35)}% for the wall reversal); the target is {book?.account.indexDesk?.targetPct ?? 60}% above it.</li>
            <li>The stop-loss trails: the server can move it up as the price rises.</li>
            <li>{MODE_NOTE[book?.account.indexDesk?.mode ?? 'MANUAL']}. An automatic buy happens at most once per contract a day, and one open position per index.</li>
          </ul>
        </Card>
      )}
    </div>
  );
}
