'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import type { PaperAccountDto, PaperClosedTradeDto, PaperOrderDto, PaperPositionDto } from '@atp/types';
import { Card, ErrorState, LoadingState } from '../../components/ui/Primitives';
import { useLiveMarket } from '../../components/AppShell';
import { createClientOrderId } from '@atp/api-client';
import { apiClient } from '../../lib/api';
import { MarketSentimentCompass } from '../../components/MarketSentimentCompass';
import { dayPnl } from '../../lib/day-pnl';
import { exposureBySource, holdingRows } from '../../lib/holdings';
import { Period, inPeriod } from '../../lib/performance';

type Tab = 'OVERVIEW' | 'OPEN' | 'CLOSED' | 'WAITING';
const PERIODS: Array<[Period, string]> = [['TODAY', 'Today'], ['7D', '7 days'], ['30D', '30 days'], ['ALL', 'All']];

const fmt2 = (n: number) => n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const money = (n: number) => `${n < 0 ? '-' : ''}₹${fmt2(Math.abs(n))}`;
const signed = (n: number) => `${n > 0 ? '+' : ''}${money(n)}`;
const tone = (n: number) => (n > 0 ? 'var(--bullish)' : n < 0 ? 'var(--bearish)' : 'var(--text-primary)');
const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
const istDay = (iso: string | Date) => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const held = (t: PaperClosedTradeDto) => {
  const m = Math.round((Date.parse(t.closedAt) - Date.parse(t.openedAt)) / 60_000);
  return m < 60 ? `${m}m` : m < 1440 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${Math.round(m / 1440)}d`;
};

const button = { height: 30, padding: '0 12px', borderRadius: 8, border: '1px solid var(--border-subtle)', backgroundColor: 'var(--bg-elevated)', color: 'var(--text-primary)', fontSize: '0.8125rem' } as const;
const chip = (on: boolean) => ({ ...button, borderColor: on ? 'var(--border-strong)' : 'var(--border-subtle)', backgroundColor: on ? 'var(--bg-elevated)' : 'transparent', color: on ? 'var(--text-primary)' : 'var(--text-secondary)' }) as const;
const table = { width: '100%', borderCollapse: 'collapse', fontSize: '0.8125rem', whiteSpace: 'nowrap' } as const;
const head = { borderBottom: '1px solid var(--border-subtle)', color: 'var(--text-secondary)' } as const;
const line = { borderBottom: '1px solid var(--border-subtle)' } as const;
const cell = (right = true) => ({ padding: 8, textAlign: right ? 'right' : 'left' }) as const;
const muted = { color: 'var(--text-muted)', fontSize: '0.8125rem' } as const;

function Tile({ label, value, note, color }: { label: string; value: string; note: string; color?: string }) {
  return (
    <div style={{ padding: 16, borderRadius: 12, backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}>
      <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>{label}</div>
      <div style={{ fontSize: '1.375rem', fontWeight: 500, marginTop: 4, color }}>{value}</div>
      <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{note}</div>
    </div>
  );
}

interface Data {
  account: PaperAccountDto;
  positions: PaperPositionDto[];
  orders: PaperOrderDto[];
  closed: PaperClosedTradeDto[];
  prices: Map<string, number>;
}

export default function HoldingsPage() {
  const { overview } = useLiveMarket();
  const [accounts, setAccounts] = useState<PaperAccountDto[]>([]);
  const [selected, setSelected] = useState('');
  const [data, setData] = useState<Data | null>(null);
  const [tab, setTab] = useState<Tab>('OVERVIEW');
  const [period, setPeriod] = useState<Period>('ALL');
  const [funds, setFunds] = useState('');
  const [adding, setAdding] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** The row being sold from, with the quantity typed so far. */
  const [selling, setSelling] = useState<{ symbol: string; quantity: string } | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const list = (await apiClient.listPaperAccounts()).data;
      setAccounts(list);
      const wanted = selected || window.localStorage.getItem('atp_active_paper_account');
      const account = list.find((a) => a.id === wanted) ?? list[0];
      if (!account) {
        setData(null);
        return;
      }
      const [positions, orders, performance] = await Promise.all([
        apiClient.listPaperPositions(account.id),
        apiClient.listPaperOrders(account.id),
        apiClient.getPaperPerformance(account.id),
      ]);
      const unpriced = positions.data.filter((p) => p.quantity > 0 && p.lastPrice === undefined);
      const quotes = await Promise.all(
        unpriced.map((p) => apiClient.getPaperQuote(p.symbol).then((r) => [p.symbol, r.data.price] as const).catch(() => null)),
      );
      setData({
        account,
        positions: positions.data,
        orders: orders.data,
        closed: [...performance.data.trades].reverse(),
        prices: new Map(quotes.filter((q): q is readonly [string, number] => q !== null)),
      });
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [selected]);

  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), 15_000);
    return () => clearInterval(timer);
  }, [load]);

  async function run(action: () => Promise<string>) {
    setBusy(true);
    setMessage(null);
    try {
      setMessage(await action());
      await load();
    } catch (err) {
      setMessage(`Error: ${(err as Error).message}`);
    } finally {
      setBusy(false);
    }
  }

  function addFunds(account: PaperAccountDto) {
    void run(async () => {
      const amount = Number(funds);
      await apiClient.addPaperFunds(account.id, amount);
      setFunds('');
      setAdding(false);
      return `Added ${money(amount)} of virtual cash to ${account.name}.`;
    });
  }

  function sell(account: PaperAccountDto, symbol: string, quantity: number) {
    void run(async () => {
      const res = await apiClient.closePaperPosition(account.id, symbol, createClientOrderId(), undefined, quantity);
      setSelling(null);
      return `Sold ${res.data.quantity} ${symbol} at ${money(res.data.fillPrice ?? res.data.requestedPrice)}.`;
    });
  }

  function cancel(order: PaperOrderDto) {
    void run(async () => {
      await apiClient.cancelPaperOrder(order.id);
      return `Cancelled the waiting ${order.side} of ${order.symbol}.`;
    });
  }

  if (loading) return <LoadingState label="Loading holdings" />;
  if (!data) {
    return error ? <ErrorState message={error} /> : (
      <Card title="Holdings">
        <div style={muted}>No portfolio yet. <Link href="/portfolios" style={{ color: '#60a5fa' }}>Create one</Link> to start.</div>
      </Card>
    );
  }

  const { account, orders, closed } = data;
  const priceOf = (symbol: string) => data.prices.get(symbol);
  const rows = holdingRows(data.positions, orders, priceOf);
  const waiting = orders.filter((o) => o.status === 'PENDING');
  const invested = rows.reduce((total, r) => total + r.invested, 0);
  const openPnl = rows.reduce((total, r) => total + r.pnl, 0);
  // Value now against the cash put in, so every charge paid is counted (the account's booked figure leaves out buy charges).
  const totalPnl = account.cashBalance + invested + openPnl - account.initialBalance;
  const today = dayPnl(
    orders,
    (symbol) => rows.find((r) => r.symbol === symbol)?.price,
    (symbol) => {
      const quote = overview?.stocks?.find((s) => s.symbol.toUpperCase() === symbol);
      return quote ? quote.lastPrice / (1 + quote.changePercent / 100) : undefined;
    },
  );
  const protectedRows = rows.filter((r) => r.stop !== undefined);
  const risk = protectedRows.reduce((total, r) => total + (r.risk ?? 0), 0);
  const reward = rows.reduce((total, r) => total + (r.reward ?? 0), 0);
  const shownClosed = inPeriod(closed, period);
  const tabs: Array<[Tab, string]> = [['OVERVIEW', 'Overview'], ['OPEN', `Open (${rows.length})`], ['CLOSED', `Closed (${closed.length})`], ['WAITING', `Waiting (${waiting.length})`]];

  const openTable = rows.length === 0 ? (
    <div style={muted}>Nothing held right now. <Link href="/markets">Buy something in Markets</Link>.</div>
  ) : (
    <div style={{ overflowX: 'auto' }}>
      <table style={table} className="tabular-nums">
        <thead>
          <tr style={head}>
            <th style={cell(false)}>Symbol</th><th style={cell()}>Qty</th><th style={cell()}>Average</th><th style={cell()}>Price now</th>
            <th style={cell()}>Invested</th><th style={cell()}>P&L</th><th style={cell()}>Stop-loss</th><th style={cell()}>Target</th><th style={cell()} aria-label="Actions" />
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.symbol} style={line}>
              <td style={{ ...cell(false), fontWeight: 500 }}>{r.symbol} {r.product && <span style={muted}>{r.product}</span>}</td>
              <td style={cell()}>{r.quantity}</td>
              <td style={cell()}>{money(r.average)}</td>
              <td style={cell()}>{r.price === undefined ? '—' : money(r.price)}</td>
              <td style={cell()}>{money(r.invested)}</td>
              <td style={{ ...cell(), color: tone(r.pnl), fontWeight: 500 }}>{r.price === undefined ? '—' : `${signed(r.pnl)} (${r.pnlPercent.toFixed(2)}%)`}</td>
              <td style={cell()}>{r.stop === undefined ? '—' : money(r.stop)}</td>
              <td style={cell()}>{r.target === undefined ? '—' : money(r.target)}</td>
              <td style={cell()}>
                {selling?.symbol === r.symbol ? (
                  <form style={{ display: 'inline-flex', gap: 6 }} onSubmit={(e) => { e.preventDefault(); sell(account, r.symbol, Number(selling.quantity)); }}>
                    <input aria-label={`Quantity of ${r.symbol} to sell`} type="number" min={1} max={r.quantity} step={1} required autoFocus value={selling.quantity} onChange={(e) => setSelling({ symbol: r.symbol, quantity: e.target.value })} style={{ ...button, width: 90 }} />
                    <button type="submit" disabled={busy} style={{ ...button, color: 'var(--bearish)' }}>Sell at market</button>
                    <button type="button" style={chip(false)} onClick={() => setSelling(null)}>Keep</button>
                  </form>
                ) : (
                  <button type="button" disabled={busy} style={{ ...button, color: 'var(--bearish)' }} onClick={() => setSelling({ symbol: r.symbol, quantity: String(r.quantity) })}>Sell</button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginBottom: 4 }}>Home &rsaquo; Holdings</div>
          <h1 style={{ margin: 0, fontSize: '1.75rem', fontWeight: 500 }}>Holdings</h1>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <select aria-label="Portfolio" style={button} value={account.id} onChange={(e) => { setSelected(e.target.value); window.localStorage.setItem('atp_active_paper_account', e.target.value); }}>
            {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
          {adding ? (
            <form style={{ display: 'flex', gap: 8 }} onSubmit={(e) => { e.preventDefault(); addFunds(account); }}>
              <input aria-label="Amount to add" type="number" min={1000} max={100000000} required autoFocus placeholder="Amount" value={funds} onChange={(e) => setFunds(e.target.value)} style={{ ...button, width: 130 }} />
              <button type="submit" disabled={busy} style={button}>Add</button>
              <button type="button" style={chip(false)} onClick={() => setAdding(false)}>Close</button>
            </form>
          ) : (
            <button type="button" style={button} onClick={() => setAdding(true)}>+ Add funds</button>
          )}
        </div>
      </div>

      {message && <div style={{ padding: '10px 12px', borderRadius: 8, border: '1px solid var(--border-strong)', fontSize: '0.8125rem' }}>{message}</div>}
      {error && <ErrorState message={error} />}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 12 }} className="tabular-nums">
        <Tile label="Available balance" value={money(account.cashBalance)} note={`Value ${money(account.cashBalance + invested + openPnl)}`} />
        <Tile label="Currently invested" value={money(invested)} note={`${rows.length} open · holdings ${money(invested + openPnl)}`} />
        <Tile label="Total P&L" value={signed(totalPnl)} color={tone(totalPnl)} note={`${account.initialBalance > 0 ? ((totalPnl / account.initialBalance) * 100).toFixed(2) : '0.00'}% overall · booked ${signed(totalPnl - openPnl)}`} />
        <Tile label="Today's P&L" value={signed(today.amount)} color={tone(today.amount)} note={`Open ${signed(openPnl)} (not booked)${today.approximate ? ' · includes earlier days for some' : ''}`} />
      </div>

      <MarketSentimentCompass />

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {tabs.map(([key, label]) => (
          <button key={key} type="button" aria-pressed={tab === key} style={chip(tab === key)} onClick={() => setTab(key)}>{label}</button>
        ))}
      </div>

      {tab === 'OVERVIEW' && (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 12 }} className="tabular-nums">
            <Tile label="Open P&L" value={signed(openPnl)} color={tone(openPnl)} note={`${rows.length} positions`} />
            <Tile label="Risk to stop-losses" value={money(risk)} note={`${protectedRows.length} of ${rows.length} have a stop-loss`} />
            <Tile label="Reward to targets" value={money(reward)} note={`${rows.filter((r) => r.target !== undefined).length} of ${rows.length} have a target`} />
            <Tile label="Waiting orders" value={String(waiting.length)} note={`Booked today ${signed(closed.filter((t) => istDay(t.closedAt) === istDay(new Date())).reduce((a, t) => a + t.netPnl, 0))}`} />
          </div>
          {rows.length > 0 && (
            <Card title="Where the money is" subtitle="Open positions by what bought them">
              <div style={{ overflowX: 'auto' }}>
                <table style={table} className="tabular-nums">
                  <thead>
                    <tr style={head}>
                      <th style={cell(false)}>Source</th><th style={cell()}>Positions</th><th style={cell()}>Invested</th><th style={cell()}>Share</th><th style={cell()}>Open P&L</th>
                    </tr>
                  </thead>
                  <tbody>
                    {exposureBySource(rows).map((g) => (
                      <tr key={g.source} style={line}>
                        <td style={{ ...cell(false), fontWeight: 500 }}>{g.source}</td>
                        <td style={cell()}>{g.positions}</td>
                        <td style={cell()}>{money(g.invested)}</td>
                        <td style={cell()}>{g.share.toFixed(1)}%</td>
                        <td style={{ ...cell(), color: tone(g.pnl) }}>{signed(g.pnl)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
          <Card title="Open positions">{openTable}</Card>
        </>
      )}

      {tab === 'OPEN' && <Card title="Open positions">{openTable}</Card>}

      {tab === 'CLOSED' && (
        <Card title="Closed trades" subtitle={`${shownClosed.length} exits · net ${signed(shownClosed.reduce((a, t) => a + t.netPnl, 0))} after ${money(shownClosed.reduce((a, t) => a + t.charges, 0))} charges`}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
            {PERIODS.map(([key, label]) => (
              <button key={key} type="button" aria-pressed={period === key} style={chip(period === key)} onClick={() => setPeriod(key)}>{label}</button>
            ))}
            <Link href="/performance" style={{ marginLeft: 'auto', fontSize: '0.8125rem' }}>Full performance</Link>
          </div>
          {shownClosed.length === 0 ? (
            <div style={muted}>No closed trades in this period.</div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table style={table} className="tabular-nums">
                <thead>
                  <tr style={head}>
                    <th style={cell(false)}>Trade</th><th style={cell()}>Qty</th><th style={cell()}>Bought at</th><th style={cell()}>Sold at</th>
                    <th style={cell()}>Invested</th><th style={cell()}>Charges</th><th style={cell()}>Net P&L</th><th style={cell(false)}>How it closed</th>
                  </tr>
                </thead>
                <tbody>
                  {shownClosed.map((t, i) => (
                    <tr key={`${t.symbol}-${t.closedAt}-${i}`} style={line}>
                      <td style={cell(false)}>
                        <div style={{ fontWeight: 500 }}>{t.symbol} <span style={muted}>{t.strategy}</span></div>
                        <div style={muted}>{when(t.closedAt)} · held {held(t)}</div>
                      </td>
                      <td style={cell()}>{t.quantity}</td>
                      <td style={cell()}>{money(t.entryPrice)}</td>
                      <td style={cell()}>{money(t.exitPrice)}</td>
                      <td style={cell()}>{money(t.invested)}</td>
                      <td style={cell()}>{money(t.charges)}</td>
                      <td style={{ ...cell(), color: tone(t.netPnl), fontWeight: 500 }}>{signed(t.netPnl)}</td>
                      <td style={cell(false)}>{t.exit}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {tab === 'WAITING' && (
        <Card title="Waiting orders" subtitle="Limit orders that have not traded yet">
          {waiting.length === 0 ? (
            <div style={muted}>Nothing is waiting.</div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table style={table} className="tabular-nums">
                <thead>
                  <tr style={head}>
                    <th style={cell(false)}>Symbol</th><th style={cell(false)}>Side</th><th style={cell()}>Qty</th><th style={cell()}>Limit price</th>
                    <th style={cell(false)}>Placed</th><th style={cell()} aria-label="Actions" />
                  </tr>
                </thead>
                <tbody>
                  {waiting.map((o) => (
                    <tr key={o.id} style={line}>
                      <td style={{ ...cell(false), fontWeight: 500 }}>{o.symbol}</td>
                      <td style={cell(false)}>{o.side}</td>
                      <td style={cell()}>{o.quantity}</td>
                      <td style={cell()}>{money(o.requestedPrice)}</td>
                      <td style={cell(false)}>{when(o.createdAt)}{istDay(o.createdAt) < istDay(new Date()) && <span style={muted}> · past its day, will not fill</span>}</td>
                      <td style={cell()}><button type="button" disabled={busy} style={button} onClick={() => cancel(o)}>Cancel</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
