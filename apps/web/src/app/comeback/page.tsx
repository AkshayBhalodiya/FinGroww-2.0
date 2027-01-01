'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { comeBackLegLevels, comeBackSignal, ComeBackDeskSettings, ComeBackIndexDto, ComeBackLeg, ComeBackScanDto, ComeBackSide, SetupDirection } from '@atp/types';
import { Card, ErrorState, LoadingState } from '../../components/ui/Primitives';
import { Approvals } from '../../components/Approvals';
import { useLiveMarket } from '../../components/AppShell';
import { apiClient, submitOrderWithConfirm } from '../../lib/api';
import { Book, loadBook } from '../../lib/book';
import { dayPnl } from '../../lib/day-pnl';
import { inPeriod, stats } from '../../lib/performance';

const SOURCE = 'ComeBack';
const BUDGET_KEY = 'atp_comeback_budget';
type Tab = 'DESK' | 'LOG' | 'HISTORY' | 'SETTINGS' | 'RULES';
type Strategy = 'orb' | 'range' | 'manual';

const TABS: Array<[Tab, string]> = [['DESK', 'Live desk'], ['LOG', 'Scan log'], ['HISTORY', 'Trade history'], ['SETTINGS', 'Settings'], ['RULES', 'Rules']];
const TIER = { A: 'also past the 5-day level', B: "also past the previous day's level", C: 'opening range only' } as const;
const SIDE = { CE: 'Call (CE)', PE: 'Put (PE)' } as const;

const fmt2 = (n: number) => n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const money = (n: number) => `${n < 0 ? '-' : ''}₹${fmt2(Math.abs(n))}`;
const signed = (n: number) => `${n > 0 ? '+' : ''}${money(n)}`;
const price = (n: number | null | undefined) => (n === undefined || n === null ? '—' : money(n));
const tone = (n: number) => (n > 0 ? 'var(--bullish)' : n < 0 ? 'var(--bearish)' : 'var(--text-primary)');
const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
const label = (strategy?: string) => (strategy === 'ComeBack ORB' ? 'Breakout' : strategy === 'ComeBack Range' ? 'Range move' : 'No signal');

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

const time = (iso: string) => new Date(iso).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' });
const level = (n: number | null | undefined) => (n === null || n === undefined ? '—' : fmt2(n));

const MODES: Array<[ComeBackDeskSettings['mode'], string]> = [['MANUAL', 'I place each buy'], ['ASK', 'Ask me, then buy'], ['AUTO', 'Buy automatically']];
const MODE_NOTE = { MANUAL: 'You place each buy yourself', ASK: 'The server asks before it buys', AUTO: 'The server buys live signals' };
const NUMBERS: Array<['budget' | 'capitalCap' | 'maxSignalsPerDay' | 'dailyLossLimit', string]> = [
  ['budget', 'Budget per automatic signal (₹)'],
  ['capitalCap', 'Capital cap (₹, 0 = none)'],
  ['maxSignalsPerDay', 'Most signals a day'],
  ['dailyLossLimit', "Stop after today's loss of (₹, 0 = never)"],
];

const STRATEGIES: Array<[string, string]> = [['orb', 'Breakout'], ['range', 'Range move']];
const CONFIRMATIONS: Array<[ComeBackDeskSettings['confirmation'], string]> = [
  ['TIERED', 'The opening range'],
  ['DAY', "The previous day's level too"],
  ['FIVE_DAY', 'The 5-day level too'],
];

function DeskSettings({ saved, busy, onSave }: { saved: ComeBackDeskSettings; busy: boolean; onSave: (next: ComeBackDeskSettings) => void }) {
  const [draft, setDraft] = useState(saved);
  const field = { ...button, width: 230 };
  const check = { display: 'inline-flex', alignItems: 'center', gap: 6 } as const;
  return (
    <Card title="Desk settings" subtitle="For this portfolio. No real orders are sent.">
      <form style={{ display: 'grid', gap: 14, fontSize: '0.8125rem' }} onSubmit={(e) => { e.preventDefault(); onSave(draft); }}>
        <label style={{ display: 'grid', gap: 4, justifyItems: 'start' }}>Buying
          <select style={field} value={draft.mode} onChange={(e) => setDraft({ ...draft, mode: e.target.value as ComeBackDeskSettings['mode'] })}>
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
            <label key={name} style={check}>
              <input
                type="checkbox"
                checked={draft.indices.includes(name)}
                onChange={(e) => setDraft({ ...draft, indices: e.target.checked ? [...draft.indices, name] : draft.indices.filter((i) => i !== name) })}
              />
              {name}
            </label>
          ))}
          <label style={check}>
            <input type="checkbox" checked={draft.expiryDayTrades} onChange={(e) => setDraft({ ...draft, expiryDayTrades: e.target.checked })} />
            Buy contracts that expire today (higher risk)
          </label>
          <label style={check}>
            <input type="checkbox" checked={draft.moveToCost} onChange={(e) => setDraft({ ...draft, moveToCost: e.target.checked })} />
            Move to cost
          </label>
        </div>
        <div style={row}>
          <span style={muted}>Automatic buying uses</span>
          {STRATEGIES.map(([key, label]) => (
            <label key={key} style={check}>
              <input
                type="checkbox"
                checked={draft.strategies.includes(key)}
                onChange={(e) => setDraft({ ...draft, strategies: e.target.checked ? [...draft.strategies, key] : draft.strategies.filter((s) => s !== key) })}
              />
              {label}
            </label>
          ))}
        </div>
        <div style={row}>
          <label style={{ display: 'grid', gap: 4 }}>A breakout must clear
            <select style={field} value={draft.confirmation} onChange={(e) => setDraft({ ...draft, confirmation: e.target.value as ComeBackDeskSettings['confirmation'] })}>
              {CONFIRMATIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <label style={{ display: 'grid', gap: 4 }}>Stop-loss below price (%)
            <input type="number" min={5} max={50} step="any" required style={field} value={draft.stopPct} onChange={(e) => setDraft({ ...draft, stopPct: Number(e.target.value) })} />
          </label>
          <label style={{ display: 'grid', gap: 4 }}>Target, times the risk
            <input type="number" min={0.5} max={10} step="any" required style={field} value={draft.targetR} onChange={(e) => setDraft({ ...draft, targetR: Number(e.target.value) })} />
          </label>
        </div>
        <div style={row}>
          {([['entryCutoff', 'No automatic buying from (IST)'], ['squareOff', 'Sell everything from (IST)']] as const).map(([key, label]) => (
            <label key={key} style={{ display: 'grid', gap: 4 }}>{label}
              <input type="time" min="09:30" max="15:15" required style={field} value={draft[key]} onChange={(e) => setDraft({ ...draft, [key]: e.target.value })} />
            </label>
          ))}
          {([['reentryMinutes', 'Wait after an exit, same side (min)', 240], ['flipMinutes', 'Wait after an exit, opposite side (min)', 240], ['maxOpenLegs', 'Most open legs (0 = no limit)', 30]] as const).map(([key, label, max]) => (
            <label key={key} style={{ display: 'grid', gap: 4 }}>{label}
              <input type="number" min={0} max={max} step={1} required style={field} value={draft[key]} onChange={(e) => setDraft({ ...draft, [key]: Number(e.target.value) })} />
            </label>
          ))}
        </div>
        <div style={muted}>Move to cost: when one leg is sold at its target, the stop-loss of the other legs that are in profit moves up to their buy price. It also covers buys you place yourself here.</div>
        <div><button type="submit" style={button} disabled={busy}>Save settings</button></div>
        <div style={muted}>Automatic and ask-first buying check for signals every 3 minutes, on live NSE prices only and within 10 minutes of the bar closing. The daily loss limit counts trades already closed, not open ones. &ldquo;Stop all auto buying&rdquo; on AI Radar stops them too.</div>
      </form>
    </Card>
  );
}

/** The strategy a buy on this side belongs to right now. */
const strategyFor = (index: ComeBackIndexDto, side: ComeBackSide): Strategy =>
  index.signals.orb?.side === side ? 'orb' : index.signals.range?.side === side ? 'range' : 'manual';

const lotsFor = (leg: ComeBackLeg, lotSize: number, budget: number) => Math.floor(budget / 3 / (leg.ltp * lotSize));

function IndexCard({ index, desk, budget, busy, onBuy }: { index: ComeBackIndexDto; desk?: ComeBackDeskSettings; budget: number; busy: boolean; onBuy: (side: ComeBackSide, legs: ComeBackLeg[]) => void }) {
  const signalled = index.signals.orb?.side ?? index.signals.range?.side;
  const [picked, setPicked] = useState<ComeBackSide | null>(null);
  const side: ComeBackSide = picked ?? signalled ?? (index.levels && index.spot < index.levels.orbLow ? 'PE' : 'CE');
  const l = index.levels;
  // Stop-loss and target follow the portfolio's settings.
  const legs = index.legs[side].map((leg) => (desk ? { ...leg, ...comeBackLegLevels(leg.ltp, desk) } : leg));
  const affordable = legs.filter((leg) => lotsFor(leg, index.lotSize, budget) > 0);
  const needed = Math.ceil((3 * Math.max(0, ...legs.map((leg) => leg.ltp)) * index.lotSize) / 1000) * 1000;
  const levels: Array<[string, number | null | undefined]> = [
    ['Opening range high', l?.orbHigh], ['Opening range low', l?.orbLow],
    ['Day high', l?.dayHigh], ['Day low', l?.dayLow],
    ['Previous day high', l?.prevDayHigh], ['Previous day low', l?.prevDayLow],
    ['5-day high', l?.fiveDayHigh], ['5-day low', l?.fiveDayLow],
  ];
  return (
    <Card title={index.underlying} subtitle={`Spot ${money(index.spot)} · PCR ${index.pcr ?? '—'} · expiry ${index.expiry || '—'}`}>
      <div style={{ display: 'grid', gap: 10, fontSize: '0.8125rem' }} className="tabular-nums">
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '4px 16px', padding: 10, borderRadius: 8, backgroundColor: 'var(--bg-elevated)' }}>
          {levels.map(([label, value]) => (
            <div key={label} style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
              <span style={{ color: 'var(--text-secondary)' }}>{label}</span>
              <span>{level(value)}</span>
            </div>
          ))}
        </div>
        <div style={{ color: index.signals.orb ? 'var(--bullish)' : 'var(--text-secondary)' }}>
          Breakout: {index.signals.orb ? `${SIDE[index.signals.orb.side]}, ${TIER[index.signals.orb.tier]}` : 'no live signal'}
        </div>
        <div style={{ color: index.signals.range ? 'var(--bullish)' : 'var(--text-secondary)' }}>
          Range move: {index.signals.range ? SIDE[index.signals.range.side] : 'no live signal'}
          <span style={muted}> · {index.sideways ? 'sideways' : 'not sideways'} · efficiency {index.efficiency} · {index.barFlips} turns</span>
        </div>
        <div style={muted}>{index.barTime ? `Last closed bar ${when(index.barTime)}` : 'No price bars are available right now.'}</div>

        <div style={row}>
          {(['CE', 'PE'] as const).map((s) => (
            <button key={s} type="button" aria-pressed={side === s} style={chip(side === s)} onClick={() => setPicked(s)}>{SIDE[s]}</button>
          ))}
        </div>
        <Table columns={[['Leg', true], ['Price'], ['Stop-loss'], ['Target'], ['Lots'], ['']]} empty={legs.length ? null : 'No contract price is available right now.'}>
          {legs.map((leg) => {
            const lots = lotsFor(leg, index.lotSize, budget);
            return (
              <tr key={leg.label} style={line}>
                <td style={cell(false)}>{leg.label} {leg.strike}</td>
                <td style={cell()}>{money(leg.ltp)}</td>
                <td style={cell()}>{money(leg.stopLoss)}</td>
                <td style={cell()}>{money(leg.target)}</td>
                <td style={cell()}>{lots || '—'}</td>
                <td style={cell()}><button type="button" style={button} aria-label={`Buy ${index.underlying} ${leg.label}`} disabled={busy || !lots} onClick={() => onBuy(side, [leg])}>Buy</button></td>
              </tr>
            );
          })}
        </Table>
        <div style={{ ...row, justifyContent: 'space-between' }}>
          <span style={muted}>
            {affordable.length < legs.length ? `One lot of every leg needs a budget of about ${money(needed)}.` : strategyFor(index, side) === 'manual' ? 'No signal on this side; a buy is recorded without a strategy.' : ''}
          </span>
          <button type="button" style={button} disabled={busy || !affordable.length} onClick={() => onBuy(side, affordable)}>Paper buy {affordable.length || ''} legs</button>
        </div>
      </div>
    </Card>
  );
}

export default function ComeBackPage() {
  const { overview } = useLiveMarket();
  const [tab, setTab] = useState<Tab>('DESK');
  const [scan, setScan] = useState<ComeBackScanDto | null>(null);
  const [book, setBook] = useState<Book | null>(null);
  const [budget, setBudget] = useState(50_000);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [scanRes, accRes] = await Promise.all([apiClient.scanComeBack(), apiClient.listPaperAccounts()]);
      setScan(scanRes.data);
      const saved = window.localStorage.getItem('atp_active_paper_account');
      const account = accRes.data.find((a) => a.id === saved) ?? accRes.data[0];
      setBook(account ? await loadBook(account) : null);
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const saved = Number(window.localStorage.getItem(BUDGET_KEY));
    if (saved > 0) setBudget(saved);
    void load();
    const timer = setInterval(() => void load(), 10_000);
    return () => clearInterval(timer);
  }, [load]);

  async function buy(index: ComeBackIndexDto, side: ComeBackSide, legs: ComeBackLeg[]) {
    if (!book) return;
    setBusy(true);
    setMessage(null);
    const done: string[] = [];
    const strategy = strategyFor(index, side);
    try {
      for (const leg of legs) {
        const symbol = `${index.underlying}-${index.expiry.replace(/-/g, '')}-${leg.strike}-${side}`;
        const res = await submitOrderWithConfirm({
          accountId: book.account.id,
          symbol,
          side: SetupDirection.BUY,
          orderType: 'MARKET',
          quantity: lotsFor(leg, index.lotSize, budget) * index.lotSize,
          requestedPrice: leg.ltp,
          stopLoss: leg.stopLoss,
          targetPrice: leg.target,
          trailingSl: true,
          clientOrderId: `cb-${strategy}-${symbol}-${Date.now()}`,
        });
        done.push(`${res.data.status}: ${symbol} x${res.data.quantity} at ${money(res.data.fillPrice ?? leg.ltp)}`);
      }
      setMessage(done.join(' · '));
    } catch (err) {
      setMessage([...done, `Error: ${(err as Error).message}`].join(' · '));
    } finally {
      await load();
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

  if (loading) return <LoadingState label="Loading ComeBack" />;

  const mode = book?.account.comeBackDesk?.mode ?? 'MANUAL';

  const orders = book?.orders ?? [];
  const sourceOf = (symbol: string) => orders.find((o) => o.symbol === symbol && o.side === 'BUY' && o.status === 'FILLED')?.source;
  const mine = (source?: string) => source?.startsWith(SOURCE) ?? false;
  const open = (book?.rows ?? []).filter((r) => mine(sourceOf(r.symbol)));
  const closed = (book?.closed ?? []).filter((t) => mine(t.strategy));
  const closedToday = inPeriod(closed, 'TODAY');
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

  const byStrategy = ['ComeBack ORB', 'ComeBack Range', 'ComeBack'].map((key) => ({ key, ...stats(closed.filter((t) => t.strategy === key)) }));
  const log = (scan?.indices ?? [])
    .flatMap((i) => i.log.map((entry) => ({ ...entry, underlying: i.underlying })))
    .sort((a, b) => b.time.localeCompare(a.time) || a.underlying.localeCompare(b.underlying));

  const trades = (list: typeof closed, empty: string) => (
    <Table columns={[['Contract', true], ['Strategy', true], ['Qty'], ['Closed', true], ['Entry'], ['Exit'], ['Reason', true], ['Net P&L']]} empty={list.length ? null : empty}>
      {[...list].reverse().map((t, i) => (
        <tr key={`${t.symbol}-${t.closedAt}-${i}`} style={line}>
          <td style={{ ...cell(false), fontWeight: 500 }}>{t.symbol}</td>
          <td style={cell(false)}>{label(t.strategy)}</td>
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
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 16 }}>
      <div style={{ ...row, justifyContent: 'space-between' }}>
        <div>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginBottom: 4 }}>Home &rsaquo; ComeBack</div>
          <h1 style={{ margin: 0, fontSize: '1.75rem', fontWeight: 500 }}>ComeBack</h1>
          <div style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)', marginTop: 4 }}>
            NIFTY and BANKNIFTY option buys on breakouts and range moves · No new signal after 14:30 IST · {MODE_NOTE[mode]}
          </div>
        </div>
        <label style={{ ...row, fontSize: '0.8125rem' }}>Budget for your buys (₹)
          <input
            type="number"
            min={1000}
            step={5000}
            value={budget || ''}
            onChange={(e) => {
              const value = Math.max(0, Math.floor(Number(e.target.value)) || 0);
              setBudget(value);
              window.localStorage.setItem(BUDGET_KEY, String(value));
            }}
            style={{ ...button, width: 120 }}
          />
        </label>
      </div>

      {message && <div role="status" style={{ padding: '10px 12px', borderRadius: 8, border: '1px solid var(--border-strong)', fontSize: '0.8125rem' }}>{message}</div>}
      {error && <ErrorState message={error} />}

      {book && (
        <div style={grid} className="tabular-nums">
          <Tile label="Available balance" value={money(book.account.cashBalance)} note={`${book.account.name} · invested here ${money(invested)}`} />
          <Tile label="Total P&L" value={signed(all.netPnl + openPnl)} color={tone(all.netPnl + openPnl)} note={`Closed ${signed(all.netPnl)} · open ${signed(openPnl)}`} />
          <Tile label="Today's P&L" value={signed(today.amount)} color={tone(today.amount)} note={`${closedToday.length} closed today`} />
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
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(420px, 100%), 1fr))', gap: 16 }}>
            {(scan?.indices ?? []).map((index) => <IndexCard key={index.underlying} index={index} desk={book?.account.comeBackDesk} budget={budget} busy={busy || !book} onBuy={(side, legs) => void buy(index, side, legs)} />)}
          </div>
          <Card title={`Open positions (${open.length})`} subtitle="Stop-loss and target are watched by the server; all are sold from 15:15 IST">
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

      {tab === 'LOG' && (
        <Card title={`Latest session, bar by bar (${log.length})`} subtitle="Every closed 5-minute bar after the opening range">
          <Table columns={[['Bar', true], ['Index', true], ['Close'], ['Breakout', true], ['Range move', true], ['Efficiency'], ['Turns']]} empty={log.length ? null : 'No bar has closed after the opening range yet.'}>
            {log.map((e) => (
              <tr key={`${e.underlying}-${e.time}`} style={line}>
                <td style={cell(false)}>{time(e.time)}</td>
                <td style={{ ...cell(false), fontWeight: 500 }}>{e.underlying}</td>
                <td style={cell()}>{fmt2(e.close)}</td>
                <td style={cell(false)}>{e.orb ? `${e.orb} · grade ${e.tier}` : '—'}</td>
                <td style={cell(false)}>{e.range ?? (e.sideways ? 'Sideways' : '—')}</td>
                <td style={cell()}>{e.efficiency}</td>
                <td style={cell()}>{e.barFlips}</td>
              </tr>
            ))}
          </Table>
        </Card>
      )}

      {tab === 'HISTORY' && (
        <>
          <Card title="By strategy">
            <Table columns={[['Strategy', true], ['Trades'], ['Win rate'], ['Charges'], ['Net P&L']]} empty={closed.length ? null : 'No closed trades from this desk yet.'}>
              {byStrategy.map((s) => (
                <tr key={s.key} style={line}>
                  <td style={{ ...cell(false), fontWeight: 500 }}>{label(s.key)}</td>
                  <td style={cell()}>{s.trades}</td>
                  <td style={cell()}>{s.trades ? `${s.winRate.toFixed(1)}%` : '—'}</td>
                  <td style={cell()}>{money(s.charges)}</td>
                  <td style={{ ...cell(), color: tone(s.netPnl), fontWeight: 500 }}>{signed(s.netPnl)}</td>
                </tr>
              ))}
            </Table>
          </Card>
          <Card title={`Closed trades (${closed.length})`} subtitle={`${signed(all.netPnl)} after ${money(all.charges)} charges`}>{trades(closed, 'No closed trades from this desk yet.')}</Card>
        </>
      )}

      {tab === 'SETTINGS' && book?.account.comeBackDesk && (
        <DeskSettings
          key={book.account.id}
          saved={book.account.comeBackDesk}
          busy={busy}
          onSave={(next) => void run(async () => {
            await apiClient.setComeBackDesk(book.account.id, next);
            return 'Desk settings saved.';
          })}
        />
      )}

      {tab === 'RULES' && (
        <Card title="How a signal is picked" subtitle="The signal rules are fixed; buying is set in Settings">
          <ul style={{ margin: 0, paddingLeft: 18, display: 'grid', gap: 6, fontSize: '0.8125rem' }}>
            <li>Signals come from closed 5-minute bars. The opening range is 09:15–09:30 IST.</li>
            <li>Breakout: a close above the opening range is a call signal, below it a put signal. Grade A also clears the 5-day level, grade B the previous day's, grade C neither.</li>
            <li>Range move: the day has moved at least 50 points (NIFTY) or 100 (BANKNIFTY), the 5, 10 and 15 minute directions agree, and the last six bars are not sideways (efficiency 0.35 or more, three turns or fewer).</li>
            <li>Three legs: one strike in the money, at the money and one strike out. Each gets a third of the budget, in whole lots.</li>
            <li>Stop-loss is {book?.account.comeBackDesk?.stopPct ?? 15}% below the option price; the target is {book?.account.comeBackDesk?.targetR ?? 2} times that risk above it. The stop-loss trails.</li>
            <li>No new signal after 14:30 IST. From 15:15 IST the server sells what was bought here and takes no new desk buy. A contract you also bought elsewhere is sold whole.</li>
            <li>{MODE_NOTE[mode]}. An automatic signal is bought once a day for each index, strategy and side, and not while that index has an open desk position.</li>
          </ul>
        </Card>
      )}
    </div>
  );
}
