'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { BrokerOrderDto, InstrumentItem, LiveHoldingsDto, LiveOrderCheckDto, LiveStatusDto } from '@atp/types';
import { Card, ErrorState, LoadingState } from '../../components/ui/Primitives';
import { LiveControls } from '../../components/LiveControls';
import { apiClient } from '../../lib/api';

const fmt2 = (n: number) => n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const rs = (n: number | null) => (n === null ? '—' : `${n < 0 ? '−' : ''}₹${fmt2(Math.abs(n))}`);
const tone = (n: number | null) => (n === null ? undefined : n < 0 ? 'var(--bearish)' : 'var(--bullish)');
const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });

const button = { height: 36, padding: '0 14px', borderRadius: 8, border: '1px solid var(--border-subtle)', backgroundColor: 'var(--bg-elevated)', color: 'var(--text-primary)', fontSize: '0.8125rem' } as const;
const field = { height: 34, padding: '0 10px', borderRadius: 6, border: '1px solid var(--border-subtle)', backgroundColor: 'var(--bg-elevated)', color: 'var(--text-primary)', width: '100%', minWidth: 0 } as const;
const muted = { color: 'var(--text-muted)', fontSize: '0.8125rem' } as const;
const line = { borderBottom: '1px solid var(--border-subtle)' } as const;

export default function LivePage() {
  const [status, setStatus] = useState<LiveStatusDto | null>(null);
  const [orders, setOrders] = useState<BrokerOrderDto[]>([]);
  const [held, setHeld] = useState<LiveHoldingsDto | null>(null);
  const [symbol, setSymbol] = useState('RELIANCE');
  const [quantity, setQuantity] = useState(1);
  const [side, setSide] = useState<'BUY' | 'SELL'>('BUY');
  const [orderType, setOrderType] = useState<'MARKET' | 'LIMIT' | 'STOP'>('MARKET');
  const [matches, setMatches] = useState<InstrumentItem[]>([]);
  const [price, setPrice] = useState('');
  const [result, setResult] = useState<LiveOrderCheckDto | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [state, placed] = await Promise.all([apiClient.getLiveStatus(), apiClient.listLiveOrders()]);
      setStatus(state.data);
      setOrders(placed.data);
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    }
  }, []);

  const loadHeld = useCallback(async () => {
    setHeld(null);
    // A failed request reads the same as Upstox not answering; the rest of the page still works.
    setHeld(await apiClient.getUpstoxHoldings().then((r) => r.data, () => ({ connected: true, holdings: null })));
  }, []);

  useEffect(() => {
    void load();
    void loadHeld();
  }, [load, loadHeld]);

  useEffect(() => {
    const query = symbol.trim();
    if (!query) return setMatches([]);
    const timer = setTimeout(() => {
      apiClient.searchInstruments(query).then((res) => setMatches(res.data.slice(0, 20)), () => setMatches([]));
    }, 250);
    return () => clearTimeout(timer);
  }, [symbol]);

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await action();
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (!status) return error ? <ErrorState message={error} /> : <LoadingState label="Loading live trading" />;

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 20 }}>
      <div>
        <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginBottom: 4 }}>Home &rsaquo; Live trading</div>
        <h1 style={{ margin: 0, fontSize: '1.75rem', fontWeight: 500 }}>Live trading</h1>
        <div style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)', marginTop: 4 }}>
          No real order can leave this app. Set your limits here and see what they would refuse.
        </div>
      </div>

      {error && <ErrorState message={error} />}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(320px, 100%), 1fr))', gap: 16, alignItems: 'start' }}>
        <Card title="Before any live order" subtitle={status.ready ? 'Ready' : 'Not ready'}>
          <div style={{ display: 'grid', fontSize: '0.8125rem' }}>
            {status.checks.map((c) => (
              <div key={c.id} style={{ ...line, display: 'flex', justifyContent: 'space-between', gap: 12, padding: '8px 0' }}>
                <div>
                  <div>{c.label}</div>
                  {c.detail && (
                    <div style={{ ...muted, fontSize: '0.75rem' }}>
                      {c.id === 'BROKER' ? <Link href="/brokers">{c.detail}</Link> : c.detail}
                    </div>
                  )}
                </div>
                <span style={{ fontWeight: 500, color: c.ok ? 'var(--bullish)' : 'var(--bearish)' }}>{c.ok ? 'PASS' : 'BLOCKED'}</span>
              </div>
            ))}
          </div>
        </Card>

        <LiveControls onChange={() => void load()} />

        <Card title="Check an order" subtitle="Runs your limits. Nothing is saved or sent.">
          <form
            style={{ display: 'grid', gap: 8, fontSize: '0.8125rem' }}
            onSubmit={(e) => {
              e.preventDefault();
              void run(async () => {
                const at = orderType === 'MARKET' ? undefined : Number(price);
                setResult((await apiClient.checkLiveOrder({ symbol, side, quantity, orderType, price: at })).data);
              });
            }}
          >
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}>
              <input aria-label="Symbol" list="live-symbols" required value={symbol} onChange={(e) => { setSymbol(e.target.value.toUpperCase()); setResult(null); }} style={field} />
              <select aria-label="Side" value={side} onChange={(e) => { setSide(e.target.value as 'BUY' | 'SELL'); setResult(null); }} style={field}>
                <option value="BUY">Buy</option>
                <option value="SELL">Sell</option>
              </select>
              <input aria-label="Quantity" type="number" required min={1} step={1} value={quantity || ''} onChange={(e) => { setQuantity(Number(e.target.value)); setResult(null); }} style={field} />
              <select aria-label="Order type" value={orderType} onChange={(e) => { setOrderType(e.target.value as 'MARKET' | 'LIMIT' | 'STOP'); setResult(null); }} style={field}>
                <option value="MARKET">Market</option>
                <option value="LIMIT">Limit</option>
                <option value="STOP">Stop-loss</option>
              </select>
            </div>
            <datalist id="live-symbols">
              {matches.map((m) => <option key={`${m.exchange}-${m.symbol}`} value={m.symbol}>{m.name}</option>)}
            </datalist>
            {orderType !== 'MARKET' && (
              <input aria-label={orderType === 'STOP' ? 'Trigger price' : 'Limit price'} placeholder={orderType === 'STOP' ? 'Trigger price' : 'Limit price'} type="number" required min={0.05} step={0.05} value={price} onChange={(e) => { setPrice(e.target.value); setResult(null); }} style={field} />
            )}
            <button type="submit" disabled={busy} style={button}>Run checks</button>
            {result && (
              <div style={{ color: result.reasons.length ? 'var(--bearish)' : 'var(--bullish)' }}>
                <div style={{ color: 'var(--text-primary)', fontWeight: 500 }}>Would send: {result.preview}</div>
                {result.estimatedValue !== null && <div style={{ color: 'var(--text-secondary)' }}>Order value about ₹{fmt2(result.estimatedValue)}</div>}
                {result.todayPnl !== null && <div style={{ color: 'var(--text-secondary)' }}>Today&apos;s P&amp;L in Upstox: {result.todayPnl < 0 ? '−' : ''}₹{fmt2(Math.abs(result.todayPnl))}</div>}
                {result.reasons.length ? result.reasons.map((r) => <div key={r}>{r}</div>) : 'Within your limits. It would still not be sent: see the checklist.'}
                {result.notes.map((n) => <div key={n} style={muted}>{n}</div>)}
              </div>
            )}
          </form>
        </Card>
      </div>

      <Card title="Your live orders" subtitle="Recorded here only">
        <button type="button" disabled={busy} style={{ ...button, marginBottom: 10 }} onClick={() => void run(async () => {})}>Refresh</button>
        {orders.length === 0 ? (
          <div style={muted}>No live orders yet.</div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8125rem', whiteSpace: 'nowrap' }} className="tabular-nums">
              <thead>
                <tr style={{ ...line, color: 'var(--text-secondary)', textAlign: 'left' }}>
                  {['Placed', 'Symbol', 'Side', 'Qty', 'Type', 'Price', 'Status', ''].map((c) => <th key={c} style={{ padding: 8, fontWeight: 500 }}>{c}</th>)}
                </tr>
              </thead>
              <tbody>
                {orders.map((o) => (
                  <tr key={o.id} style={line}>
                    <td style={{ padding: 8 }}>{when(o.createdAt)}</td>
                    <td style={{ padding: 8, fontWeight: 500 }}>{o.symbol}</td>
                    <td style={{ padding: 8 }}>{o.side}</td>
                    <td style={{ padding: 8 }}>{o.quantity}</td>
                    <td style={{ padding: 8 }}>{o.orderType}</td>
                    <td style={{ padding: 8 }}>{o.price ? `₹${fmt2(o.price)}` : '—'}</td>
                    <td style={{ padding: 8 }}>{o.status}</td>
                    <td style={{ padding: 8 }}>
                      {!['CANCELLED', 'FILLED', 'REJECTED'].includes(o.status) && (
                        <button type="button" disabled={busy} style={button} onClick={() => void run(() => apiClient.cancelLiveOrder(o.id))}>Cancel</button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title="Live holdings" subtitle="Read from your Upstox account">
        {!held ? (
          <div style={muted}>Reading Upstox…</div>
        ) : !held.connected ? (
          <div style={muted}>Upstox is not connected. <Link href="/brokers">Connect it under Brokers &amp; Tax</Link> to see what you hold.</div>
        ) : (
          <div style={{ display: 'grid', gap: 10 }}>
            {!held.holdings ? (
              <div style={{ ...muted, color: 'var(--bearish)' }}>Could not read your holdings from Upstox.</div>
            ) : held.holdings.length === 0 ? (
              <div style={muted}>Nothing held at Upstox.</div>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8125rem', whiteSpace: 'nowrap' }} className="tabular-nums">
                  <thead>
                    <tr style={{ ...line, color: 'var(--text-secondary)', textAlign: 'left' }}>
                      {['Symbol', 'Held as', 'Qty', 'Average', 'Last', 'Invested', 'P&L', 'Charges', 'Net P&L', 'Break-even'].map((c) => <th key={c} style={{ padding: 8, fontWeight: 500 }}>{c}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {held.holdings.map((h) => (
                      <tr key={`${h.kind}-${h.exchange}-${h.symbol}`} style={line}>
                        <td style={{ padding: 8, fontWeight: 500 }}>{h.symbol} <span style={muted}>{h.exchange}</span></td>
                        <td style={{ padding: 8 }}>{h.kind === 'HOLDING' ? 'Holding' : 'Position'}</td>
                        <td style={{ padding: 8 }}>{h.quantity}{h.t1Quantity > 0 && <span style={muted}> · T1 {h.t1Quantity}</span>}</td>
                        <td style={{ padding: 8 }}>{h.averagePrice === null ? '—' : `₹${fmt2(h.averagePrice)}`}</td>
                        <td style={{ padding: 8 }}>{h.lastPrice === null ? '—' : `₹${fmt2(h.lastPrice)}`}</td>
                        <td style={{ padding: 8 }}>{rs(h.invested)}</td>
                        <td style={{ padding: 8, color: tone(h.pnl) }}>{rs(h.pnl)}</td>
                        <td style={{ padding: 8 }}>{rs(h.charges)}</td>
                        <td style={{ padding: 8, color: tone(h.netPnl) }}>{rs(h.netPnl)}</td>
                        <td style={{ padding: 8 }}>{rs(h.breakEven)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <div style={{ ...muted, fontSize: '0.75rem' }}>Charges are estimated taxes and exchange fees for buying and selling now; brokerage and DP charges are not included.</div>
            <button type="button" style={{ ...button, justifySelf: 'start' }} onClick={() => void loadHeld()}>Refresh</button>
          </div>
        )}
      </Card>
    </div>
  );
}
