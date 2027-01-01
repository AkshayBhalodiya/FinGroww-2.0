'use client';

import { useCallback, useEffect, useState } from 'react';
import { SetupDirection } from '@atp/types';
import type { PaperOrderDto } from '@atp/types';
import { Card } from './ui/Primitives';
import { apiClient } from '../lib/api';

type Waiting = PaperOrderDto & { price?: number };
type Draft = { id: string; quantity: string; requestedPrice: string; stopLoss: string; targetPrice: string };

const fmt2 = (n: number) => n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const field = { height: 32, padding: '0 8px', borderRadius: 8, backgroundColor: 'var(--bg-elevated)', color: 'var(--text-primary)', border: '1px solid var(--border-subtle)', width: '100%', minWidth: 0 } as const;
const button = { height: 32, padding: '0 12px', borderRadius: 8, border: '1px solid var(--border-subtle)', backgroundColor: 'var(--bg-elevated)', color: 'var(--text-primary)', fontSize: '0.8125rem' } as const;
const muted = { color: 'var(--text-muted)', fontSize: '0.8125rem' } as const;
const FIELDS: Array<[Exclude<keyof Draft, 'id'>, string]> = [['quantity', 'Quantity'], ['requestedPrice', 'Buy at'], ['stopLoss', 'Stop-loss'], ['targetPrice', 'Target']];

/** Buys of one portfolio still waiting for their price. onChange runs after any of them is changed. */
export function WaitingOrders({ accountId, refresh, onChange }: { accountId: string; refresh: number; onChange: () => void }) {
  const [orders, setOrders] = useState<Waiting[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  /** The order whose "buy now" has been pressed once. */
  const [confirming, setConfirming] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    const waiting = (await apiClient.listPaperOrders(accountId)).data.filter((o) => o.status === 'PENDING' && o.side === SetupDirection.BUY);
    setOrders(await Promise.all(waiting.map(async (o) => ({ ...o, price: await apiClient.getPaperQuote(o.symbol).then((q) => q.data.price, () => undefined) }))));
  }, [accountId]);

  // Only another portfolio clears the card; a refresh must leave the result message in place.
  useEffect(() => {
    setOrders([]);
    setDraft(null);
    setMessage(null);
  }, [accountId]);

  useEffect(() => {
    const reload = () => void load().catch(() => {});
    reload();
    const timer = setInterval(reload, 30_000);
    return () => clearInterval(timer);
  }, [load, refresh]);

  async function run(action: () => Promise<unknown>, done: string) {
    setBusy(true);
    setMessage(null);
    try {
      await action();
      setMessage(done);
      setDraft(null);
      onChange();
    } catch (err) {
      setMessage(`Error: ${(err as Error).message}`);
    } finally {
      setConfirming(null);
      setBusy(false);
      void load().catch(() => {});
    }
  }

  const level = (v: string) => (Number(v) > 0 ? Number(v) : undefined);

  return (
    <Card title="Waiting orders" subtitle="Buys in this portfolio still waiting for their price. They expire at the end of the day.">
      <div style={{ display: 'grid', gap: 8, fontSize: '0.8125rem' }} className="tabular-nums">
        {message && <div style={{ padding: '8px 12px', borderRadius: 8, border: '1px solid var(--border-strong)' }}>{message}</div>}
        {orders.length === 0 && <div style={muted}>Nothing is waiting.</div>}
        {orders.map((o) => (
          <div key={o.id} style={{ padding: 12, borderRadius: 8, border: '1px solid var(--border-subtle)', display: 'grid', gap: 8 }}>
            <div>
              <strong style={{ fontWeight: 500 }}>{o.symbol}</strong> · {o.quantity} at ₹{fmt2(o.requestedPrice)}
              {o.triggerPrice ? <span style={muted}> · {o.orderType === 'LIMIT' ? `stop-limit, trigger ₹${fmt2(o.triggerPrice)}` : 'stop order'}</span> : null}
              {o.source ? <span style={muted}> · {o.source}</span> : null}
            </div>
            <div style={muted}>
              {o.price === undefined ? 'Price not available' : `Now ₹${fmt2(o.price)}, ${Math.abs(((o.price - o.requestedPrice) / o.requestedPrice) * 100).toFixed(1)}% ${o.price >= o.requestedPrice ? 'above' : 'below'} the order`}
              {o.stopLoss ? ` · stop ₹${fmt2(o.stopLoss)}` : ' · no stop'}{o.targetPrice ? ` · target ₹${fmt2(o.targetPrice)}` : ''}
            </div>
            {draft?.id === o.id && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(110px, 1fr))', gap: 8 }}>
                {FIELDS.map(([name, label]) => (
                  <label key={name} style={{ display: 'grid', gap: 4 }}>
                    <span>{name === 'requestedPrice' && o.triggerPrice ? (o.orderType === 'LIMIT' ? 'Limit price' : 'Trigger price') : label}</span>
                    <input type="number" min={0} value={draft[name]} onChange={(e) => setDraft({ ...draft, [name]: e.target.value })} style={field} />
                  </label>
                ))}
              </div>
            )}
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {draft?.id === o.id ? (
                <>
                  <button type="button" style={button} disabled={busy || !(Number(draft.quantity) >= 1) || !(Number(draft.requestedPrice) > 0)} onClick={() => void run(() => apiClient.amendPaperOrder(o.id, { quantity: Math.floor(Number(draft.quantity)), requestedPrice: Number(draft.requestedPrice), stopLoss: level(draft.stopLoss), targetPrice: level(draft.targetPrice) }), `${o.symbol} order changed.`)}>Save</button>
                  <button type="button" style={button} onClick={() => setDraft(null)}>Keep as is</button>
                </>
              ) : (
                <>
                  <button type="button" style={button} disabled={busy} onClick={() => { setConfirming(null); setDraft({ id: o.id, quantity: String(o.quantity), requestedPrice: String(o.requestedPrice), stopLoss: o.stopLoss ? String(o.stopLoss) : '', targetPrice: o.targetPrice ? String(o.targetPrice) : '' }); }}>Change</button>
                  <button type="button" style={button} disabled={busy} onClick={() => (confirming === o.id ? void run(() => apiClient.fillPaperOrderNow(o.id), `${o.symbol} bought at market.`) : setConfirming(o.id))}>
                    {confirming === o.id ? `Confirm: buy ${o.quantity} at market` : 'Buy now'}
                  </button>
                  <button type="button" style={button} disabled={busy} onClick={() => void run(() => apiClient.cancelPaperOrder(o.id), `${o.symbol} order cancelled.`)}>Cancel order</button>
                </>
              )}
            </div>
          </div>
        ))}
      </div>
    </Card>
  );
}
