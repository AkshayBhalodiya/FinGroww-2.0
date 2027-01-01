'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import type { PaperOrderDto } from '@atp/types';
import { Card, ErrorState, LoadingState } from '../../components/ui/Primitives';
import { useLiveMarket } from '../../components/AppShell';
import { apiClient } from '../../lib/api';
import { dayPnl } from '../../lib/day-pnl';
import { downloadTable } from '../../lib/download';
import type { HoldingRow } from '../../lib/holdings';
import { Book, loadBook } from '../../lib/book';
import { Period, inPeriod, stats } from '../../lib/performance';
import { orderLabel } from '../../components/OrderType';

type Tab = 'WAITING' | 'OPEN' | 'TRADES';
const PERIODS: Array<[Period, string]> = [['TODAY', 'Today'], ['7D', '7 days'], ['30D', '30 days'], ['ALL', 'All']];
const EVERY = 'All sources';

const fmt2 = (n: number) => n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const money = (n: number) => `${n < 0 ? '-' : ''}₹${fmt2(Math.abs(n))}`;
const signed = (n: number) => `${n > 0 ? '+' : ''}${money(n)}`;
const price = (n: number | undefined) => (n === undefined ? '—' : money(n));
const tone = (n: number) => (n > 0 ? 'var(--bullish)' : n < 0 ? 'var(--bearish)' : 'var(--text-primary)');
const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
const istDay = (iso: string | Date) => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const tradedAt = (o: PaperOrderDto) => o.filledAt ?? o.createdAt;

const button = { height: 30, padding: '0 12px', borderRadius: 8, border: '1px solid var(--border-subtle)', backgroundColor: 'var(--bg-elevated)', color: 'var(--text-primary)', fontSize: '0.8125rem' } as const;
const chip = (on: boolean) => ({ ...button, borderColor: on ? 'var(--border-strong)' : 'var(--border-subtle)', backgroundColor: on ? 'var(--bg-elevated)' : 'transparent', color: on ? 'var(--text-primary)' : 'var(--text-secondary)' }) as const;
const table = { width: '100%', borderCollapse: 'collapse', fontSize: '0.8125rem', whiteSpace: 'nowrap' } as const;
const head = { borderBottom: '1px solid var(--border-subtle)', color: 'var(--text-secondary)' } as const;
const line = { borderBottom: '1px solid var(--border-subtle)' } as const;
const cell = (right = true) => ({ padding: 8, textAlign: right ? 'right' : 'left' }) as const;
const muted = { color: 'var(--text-muted)', fontSize: '0.8125rem' } as const;
const row = { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' } as const;
const grid = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 10 } as const;

function Tile({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <div style={{ padding: 12, borderRadius: 10, backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}>
      <div style={{ fontSize: '0.6875rem', color: 'var(--text-secondary)' }}>{label}</div>
      <div style={{ fontSize: '1.125rem', fontWeight: 500, marginTop: 2, color }}>{value}</div>
    </div>
  );
}

const Choices = <T extends string>({ options, value, onPick }: { options: Array<[T, string]>; value: T; onPick: (key: T) => void }) => (
  <div style={row}>
    {options.map(([key, label]) => (
      <button key={key} type="button" aria-pressed={value === key} style={chip(value === key)} onClick={() => onPick(key)}>{label}</button>
    ))}
  </div>
);

function Name({ symbol, source, portfolio }: { symbol: string; source?: string; portfolio?: string }) {
  return (
    <td style={cell(false)}>
      <div style={{ fontWeight: 500 }}>{symbol}</div>
      <div style={muted}>{[source, portfolio].filter(Boolean).join(' · ')}</div>
    </td>
  );
}

function Table({ columns, empty, children }: { columns: Array<[string, boolean?]>; empty: string | null; children: React.ReactNode }) {
  if (empty) return <div style={muted}>{empty}</div>;
  return (
    <div style={{ overflowX: 'auto' }}>
      <table style={table} className="tabular-nums">
        <thead>
          <tr style={head}>
            {columns.map(([label, left], i) => <th key={label || i} style={cell(!left)}>{label}</th>)}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

export default function OrdersPage() {
  const { overview } = useLiveMarket();
  const [books, setBooks] = useState<Book[] | null>(null);
  const [activeName, setActiveName] = useState('This portfolio');
  const [scope, setScope] = useState<'ACTIVE' | 'ALL'>('ACTIVE');
  const [tab, setTab] = useState<Tab>('WAITING');
  const [view, setView] = useState<'TRADES' | 'RAW'>('TRADES');
  const [period, setPeriod] = useState<Period>('ALL');
  const [source, setSource] = useState(EVERY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ accountId: string; symbol: string; stop: string; target: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const accounts = (await apiClient.listPaperAccounts()).data;
      const saved = window.localStorage.getItem('atp_active_paper_account');
      const active = accounts.find((a) => a.id === saved) ?? accounts[0];
      if (active) setActiveName(active.name);
      const chosen = scope === 'ALL' ? accounts : active ? [active] : [];
      setBooks(await Promise.all(chosen.map(loadBook)));
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    }
  }, [scope]);

  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), 15_000);
    return () => clearInterval(timer);
  }, [load]);

  async function cancel(order: PaperOrderDto) {
    setBusy(true);
    try {
      await apiClient.cancelPaperOrder(order.id);
      setMessage(`Cancelled the waiting ${order.side} of ${order.symbol}.`);
    } catch (err) {
      setMessage(`Could not cancel ${order.symbol}: ${(err as Error).message}`);
    }
    await load();
    setBusy(false);
  }

  async function saveLevels() {
    if (!editing) return;
    const { accountId, symbol, stop, target } = editing;
    setBusy(true);
    try {
      await apiClient.setPaperLevels(accountId, symbol, stop ? Number(stop) : null, target ? Number(target) : null);
      setMessage(`Saved the stop-loss and target of ${symbol}.`);
      setEditing(null);
    } catch (err) {
      setMessage(`Could not save ${symbol}: ${(err as Error).message}`);
    }
    await load();
    setBusy(false);
  }

  if (!books) return error ? <ErrorState message={error} /> : <LoadingState label="Loading orders" />;

  const previousClose = (symbol: string) => {
    const quote = overview?.stocks?.find((s) => s.symbol.toUpperCase() === symbol);
    return quote ? quote.lastPrice / (1 + quote.changePercent / 100) : undefined;
  };
  let cash = 0, invested = 0, totalPnl = 0, todayPnl = 0;
  for (const b of books) {
    const held = b.rows.reduce((total, r) => total + r.invested, 0);
    const open = b.rows.reduce((total, r) => total + r.pnl, 0);
    cash += b.account.cashBalance;
    invested += held;
    totalPnl += b.account.cashBalance + held + open - b.account.initialBalance;
    todayPnl += dayPnl(b.orders, (symbol) => b.rows.find((r) => r.symbol === symbol)?.price, previousClose).amount;
  }

  // The portfolio is named on each line only when more than one is on screen.
  const named = <T,>(pick: (b: Book) => T[]) => books.flatMap((b) => pick(b).map((item) => ({ item, accountId: b.account.id, portfolio: books.length > 1 ? b.account.name : undefined })));
  const orders = named((b) => b.orders).sort((a, b) => tradedAt(b.item).localeCompare(tradedAt(a.item)));
  const closed = named((b) => b.closed).sort((a, b) => b.item.closedAt.localeCompare(a.item.closedAt));
  const holdings = named((b) => b.rows);
  const sources = [EVERY, ...[...new Set([...orders.map((o) => o.item.source ?? 'Manual'), ...closed.map((t) => t.item.strategy)])].sort()];
  const fromSource = (name: string) => source === EVERY || source === name;
  const sourceOfRow = (symbol: string, portfolio?: string) =>
    orders.find((o) => o.portfolio === portfolio && o.item.symbol === symbol && o.item.side === 'BUY' && o.item.status === 'FILLED')?.item.source ?? 'Manual';

  const waiting = orders.filter((o) => o.item.status === 'PENDING' && fromSource(o.item.source ?? 'Manual'));
  const open = holdings
    .map((h) => ({ ...h, source: sourceOfRow(h.item.symbol, h.portfolio) }))
    .filter((h) => fromSource(h.source));
  const dated = closed.filter((t) => fromSource(t.item.strategy)).map((t) => ({ ...t, closedAt: t.item.closedAt }));
  const trades = inPeriod(dated, period);
  const raw = inPeriod(orders.filter((o) => fromSource(o.item.source ?? 'Manual')).map((o) => ({ ...o, closedAt: tradedAt(o.item) })), period);
  const s = stats(trades.map((t) => t.item));
  const tradeMoney = trades.reduce((total, t) => total + t.item.invested, 0);

  function download(kind: 'csv' | 'xls') {
    if (view === 'TRADES') {
      downloadTable(`trades-${period.toLowerCase()}`, kind, [
        ['Symbol', 'Source', 'Qty', 'Opened', 'Closed', 'Entry', 'Stop-loss', 'Target', 'Exit', 'Reason', 'Invested', 'Charges', 'Gross P&L', 'Net P&L'],
        ...trades.map(({ item: t }) => [t.symbol, t.strategy, t.quantity, t.openedAt, t.closedAt, t.entryPrice, t.stopLoss ?? '', t.targetPrice ?? '', t.exitPrice, t.exit, t.invested, t.charges, t.grossPnl, t.netPnl]),
      ]);
    } else {
      downloadTable(`orders-${period.toLowerCase()}`, kind, [
        ['Time', 'Symbol', 'Source', 'Side', 'Type', 'Qty', 'Price', 'Stop-loss', 'Target', 'Charges', 'Status'],
        ...raw.map(({ item: o }) => [tradedAt(o), o.symbol, o.source ?? 'Manual', o.side, orderLabel(o), o.quantity, o.fillPrice ?? o.requestedPrice, o.stopLoss ?? '', o.targetPrice ?? '', o.charges, o.cancelReason ? `${o.status}: ${o.cancelReason}` : o.status]),
      ]);
    }
  }

  const exportable = view === 'TRADES' ? trades.length : raw.length;

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div style={{ ...row, justifyContent: 'space-between', gap: 12 }}>
        <div>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginBottom: 4 }}>Home &rsaquo; Orders</div>
          <h1 style={{ margin: 0, fontSize: '1.75rem', fontWeight: 500 }}>Orders</h1>
        </div>
        <Choices options={[['ACTIVE', activeName], ['ALL', 'All portfolios']]} value={scope} onPick={setScope} />
      </div>

      {message && <div role="status" style={{ padding: '10px 12px', borderRadius: 8, border: '1px solid var(--border-strong)', fontSize: '0.8125rem' }}>{message}</div>}
      {error && <ErrorState message={error} />}

      <div style={grid} className="tabular-nums">
        <Tile label="Available balance" value={money(cash)} />
        <Tile label="Currently invested" value={money(invested)} />
        <Tile label="Total P&L" value={signed(totalPnl)} color={tone(totalPnl)} />
        <Tile label="Today's P&L" value={signed(todayPnl)} color={tone(todayPnl)} />
      </div>

      <Choices options={[['WAITING', `Waiting (${waiting.length})`], ['OPEN', `Open (${open.length})`], ['TRADES', `Trades (${dated.length})`]]} value={tab} onPick={setTab} />
      <Choices options={sources.map((name) => [name, name] as [string, string])} value={source} onPick={setSource} />

      {tab === 'WAITING' && (
        <Card title="Waiting orders" subtitle="Limit and stop orders that have not traded yet">
          <Table columns={[['Symbol', true], ['Side', true], ['Qty'], ['Price'], ['Stop-loss'], ['Target'], ['Placed', true], ['']]} empty={waiting.length ? null : 'Nothing is waiting.'}>
            {waiting.map(({ item: o, portfolio }) => (
              <tr key={o.id} style={line}>
                <Name symbol={o.symbol} source={o.source} portfolio={portfolio} />
                <td style={{ ...cell(false), color: o.side === 'BUY' ? 'var(--bullish)' : 'var(--bearish)' }}>{o.side}</td>
                <td style={cell()}>{o.quantity}</td>
                <td style={cell()}>
                  {money(o.requestedPrice)}
                  {o.triggerPrice ? <div style={muted}>{o.orderType === 'LIMIT' ? `Trigger ${money(o.triggerPrice)}` : 'Stop'}</div> : null}
                </td>
                <td style={cell()}>{price(o.stopLoss)}</td>
                <td style={cell()}>{price(o.targetPrice)}</td>
                <td style={cell(false)}>{when(o.createdAt)}{istDay(o.createdAt) < istDay(new Date()) && <span style={muted}> · past its day, will not fill</span>}</td>
                <td style={cell()}><button type="button" disabled={busy} style={{ ...button, color: 'var(--bearish)' }} onClick={() => void cancel(o)}>Cancel</button></td>
              </tr>
            ))}
          </Table>
        </Card>
      )}

      {tab === 'OPEN' && (
        <Card title="Stop-losses and targets" subtitle="Levels watched on open positions, checked about every 15 seconds">
          <Table columns={[['Symbol', true], ['Qty'], ['Average'], ['Price now'], ['Stop-loss'], ['Target'], ['P&L'], ['']]} empty={open.length ? null : 'No open positions.'}>
            {open.map(({ item: h, accountId, portfolio, source: from }) => {
              const edit = editing?.accountId === accountId && editing.symbol === h.symbol ? editing : null;
              const field = (label: string, key: 'stop' | 'target') => (
                <input
                  type="number"
                  min="0.05"
                  step="0.05"
                  aria-label={`${label} for ${h.symbol}`}
                  value={edit?.[key] ?? ''}
                  onChange={(e) => edit && setEditing({ ...edit, [key]: e.target.value })}
                  placeholder="None"
                  style={{ ...button, width: 100, textAlign: 'right' }}
                />
              );
              return (
                <tr key={`${accountId}-${h.symbol}`} style={line}>
                  <Name symbol={h.symbol} source={from} portfolio={portfolio} />
                  <td style={cell()}>{h.quantity}</td>
                  <td style={cell()}>{money(h.average)}</td>
                  <td style={cell()}>{price(h.price)}</td>
                  <td style={cell()}>{edit ? field('Stop-loss', 'stop') : price(h.stop)}</td>
                  <td style={cell()}>{edit ? field('Target', 'target') : price(h.target)}</td>
                  <td style={{ ...cell(), color: tone(h.pnl), fontWeight: 500 }}>{h.price === undefined ? '—' : signed(h.pnl)}</td>
                  <td style={cell()}>
                    {edit ? (
                      <>
                        <button type="button" disabled={busy} style={button} onClick={() => void saveLevels()}>Save</button>{' '}
                        <button type="button" style={button} onClick={() => setEditing(null)}>Close</button>
                      </>
                    ) : (
                      <button type="button" style={button} onClick={() => setEditing({ accountId, symbol: h.symbol, stop: h.stop?.toString() ?? '', target: h.target?.toString() ?? '' })}>Edit</button>
                    )}
                  </td>
                </tr>
              );
            })}
          </Table>
          <div style={{ marginTop: 12, fontSize: '0.8125rem' }}><Link href="/holdings" style={{ color: '#60a5fa' }}>Sell or review positions in Holdings</Link></div>
        </Card>
      )}

      {tab === 'TRADES' && (
        <>
          <div style={{ ...row, justifyContent: 'space-between' }}>
            <Choices options={[['TRADES', 'Closed trades'], ['RAW', 'All orders, incl. cancelled']]} value={view} onPick={setView} />
            <Choices options={PERIODS} value={period} onPick={setPeriod} />
            <div style={row}>
              <button type="button" style={button} disabled={!exportable} onClick={() => download('csv')}>Export CSV</button>
              <button type="button" style={button} disabled={!exportable} onClick={() => download('xls')}>Export Excel</button>
            </div>
          </div>

          {view === 'TRADES' ? (
            <>
              <div style={grid} className="tabular-nums">
                <Tile label="Trades" value={`${s.trades} (${s.wins}W / ${s.losses}L)`} />
                <Tile label="Total invested" value={money(tradeMoney)} />
                <Tile label="Gross P&L" value={signed(s.grossPnl)} color={tone(s.grossPnl)} />
                <Tile label="Charges" value={money(s.charges)} />
                <Tile label="Invested + net P&L" value={money(tradeMoney + s.netPnl)} />
                <Tile label="P&L after charges" value={signed(s.netPnl)} color={tone(s.netPnl)} />
              </div>
              <Card title="Closed trades" subtitle={`${trades.length} exits`}>
                <Table columns={[['Symbol', true], ['Qty'], ['Opened / closed', true], ['Entry'], ['Stop / target'], ['Exit'], ['Reason', true], ['Invested'], ['Charges'], ['Gross P&L'], ['Net P&L']]} empty={trades.length ? null : 'No closed trades in this period.'}>
                  {trades.map(({ item: t, portfolio }, i) => (
                    <tr key={`${t.symbol}-${t.closedAt}-${i}`} style={line}>
                      <Name symbol={t.symbol} source={t.strategy} portfolio={portfolio} />
                      <td style={cell()}>{t.quantity}</td>
                      <td style={cell(false)}><div>{when(t.openedAt)}</div><div>{when(t.closedAt)}</div></td>
                      <td style={cell()}>{money(t.entryPrice)}</td>
                      <td style={cell()}><div>{price(t.stopLoss)}</div><div>{price(t.targetPrice)}</div></td>
                      <td style={cell()}>{money(t.exitPrice)}</td>
                      <td style={cell(false)}>{t.exit}</td>
                      <td style={cell()}>{money(t.invested)}</td>
                      <td style={cell()}>{money(t.charges)}</td>
                      <td style={{ ...cell(), color: tone(t.grossPnl) }}>{signed(t.grossPnl)}</td>
                      <td style={{ ...cell(), color: tone(t.netPnl), fontWeight: 500 }}>{signed(t.netPnl)}{t.invested > 0 && <div>{((t.netPnl / t.invested) * 100).toFixed(2)}%</div>}</td>
                    </tr>
                  ))}
                </Table>
              </Card>
            </>
          ) : (
            <Card title="All orders" subtitle={`${raw.length} orders`}>
              <Table columns={[['Time', true], ['Symbol', true], ['Side', true], ['Qty'], ['Price'], ['Stop / target'], ['Charges'], ['Status', true]]} empty={raw.length ? null : 'No orders in this period.'}>
                {raw.map(({ item: o, portfolio }) => (
                  <tr key={o.id} style={line}>
                    <td style={cell(false)}>{when(tradedAt(o))}</td>
                    <Name symbol={o.symbol} source={o.source} portfolio={portfolio} />
                    <td style={{ ...cell(false), color: o.side === 'BUY' ? 'var(--bullish)' : 'var(--bearish)' }}>{o.side} <span style={muted}>{orderLabel(o)}</span></td>
                    <td style={cell()}>{o.requestedQuantity ? `${o.quantity} of ${o.requestedQuantity}` : o.quantity}</td>
                    <td style={cell()}>{money(o.fillPrice ?? o.requestedPrice)}</td>
                    <td style={cell()}><div>{price(o.stopLoss)}</div><div>{price(o.targetPrice)}</div></td>
                    <td style={cell()}>{money(o.charges)}</td>
                    <td style={cell(false)}>{o.status}{o.cancelReason && <div style={muted}>{o.cancelReason}</div>}</td>
                  </tr>
                ))}
              </Table>
            </Card>
          )}
        </>
      )}
    </div>
  );
}
