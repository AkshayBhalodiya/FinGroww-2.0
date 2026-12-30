'use client';

import { useEffect, useMemo, useState } from 'react';
import { PaperOrderDto } from '@atp/types';
import { Card, LoadingState } from '../../components/ui/Primitives';
import { apiClient } from '../../lib/api';

function fmt2(n: number): string {
  return n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export default function OrdersPage() {
  const [accountId, setAccountId] = useState<string | null>(null);
  const [orders, setOrders] = useState<PaperOrderDto[]>([]);
  const [tab, setTab] = useState<'ALL' | 'OPEN' | 'FILLED' | 'CANCELLED'>('ALL');
  const [loading, setLoading] = useState(true);

  async function load() {
    try {
      const accRes = await apiClient.listPaperAccounts();
      const acc = accRes.data[0];
      if (!acc) return;
      setAccountId(acc.id);
      const res = await apiClient.listPaperOrders(acc.id);
      setOrders(res.data);
    } catch {
      // Signed out
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  const filtered = useMemo(() => {
    if (tab === 'ALL') return orders;
    if (tab === 'OPEN') return orders.filter((o) => o.status === 'PENDING');
    return orders.filter((o) => o.status === tab);
  }, [orders, tab]);

  async function onCancel(orderId: string) {
    if (!accountId) return;
    await apiClient.cancelPaperOrder(orderId).catch(() => {});
    await load();
  }

  return (
    <div style={{ display: 'grid', gap: 20 }}>
      <div>
        <h1 style={{ margin: 0, fontSize: '1.75rem', fontWeight: 500 }}>Orders &amp; Bracket OCO</h1>
        <div style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)', marginTop: 4 }}>
          Live paper order book with linked Stop-Loss, Target &amp; Trailing SL protection
        </div>
      </div>

      <div style={{ display: 'flex', gap: 8 }}>
        {(['ALL', 'OPEN', 'FILLED', 'CANCELLED'] as const).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            style={{
              height: 32,
              padding: '0 12px',
              borderRadius: 8,
              border: `1px solid ${tab === t ? 'var(--border-strong)' : 'var(--border-subtle)'}`,
              backgroundColor: tab === t ? 'var(--bg-elevated)' : 'transparent',
              color: tab === t ? 'var(--text-primary)' : 'var(--text-secondary)',
              fontSize: '0.8125rem',
            }}
          >
            {t}
          </button>
        ))}
      </div>

      {loading ? (
        <LoadingState label="Loading orders" />
      ) : (
        <Card title="Order Book" subtitle={`${filtered.length} orders`}>
          {filtered.length === 0 ? (
            <div style={{ color: 'var(--text-muted)', fontSize: '0.8125rem' }}>No orders in this filter.</div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8125rem' }} className="tabular-nums">
                <thead>
                  <tr style={{ borderBottom: '1px solid var(--border-subtle)', color: 'var(--text-secondary)' }}>
                    <th style={{ padding: 8, textAlign: 'left', fontWeight: 500 }}>TIME</th>
                    <th style={{ padding: 8, textAlign: 'left', fontWeight: 500 }}>SYMBOL</th>
                    <th style={{ padding: 8, textAlign: 'left', fontWeight: 500 }}>SIDE</th>
                    <th style={{ padding: 8, textAlign: 'right', fontWeight: 500 }}>QTY</th>
                    <th style={{ padding: 8, textAlign: 'right', fontWeight: 500 }}>PRICE</th>
                    <th style={{ padding: 8, textAlign: 'right', fontWeight: 500 }}>OCO SL / TARGET</th>
                    <th style={{ padding: 8, textAlign: 'right', fontWeight: 500 }}>STATUS</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((o) => (
                    <tr key={o.id} style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                      <td style={{ padding: 8, color: 'var(--text-secondary)' }}>
                        {new Date(o.createdAt).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                      </td>
                      <td style={{ padding: 8, fontWeight: 500 }}>{o.symbol}</td>
                      <td style={{ padding: 8, color: o.side === 'BUY' ? 'var(--bullish)' : 'var(--bearish)' }}>{o.side}</td>
                      <td style={{ padding: 8, textAlign: 'right' }}>{o.quantity}</td>
                      <td style={{ padding: 8, textAlign: 'right' }}>₹{fmt2(o.fillPrice ?? o.requestedPrice)}</td>
                      <td style={{ padding: 8, textAlign: 'right', color: 'var(--text-secondary)' }}>
                        {o.stopLoss || o.targetPrice
                          ? `SL ₹${o.stopLoss ? fmt2(o.stopLoss) : '—'} · T ₹${o.targetPrice ? fmt2(o.targetPrice) : '—'}`
                          : '—'}
                      </td>
                      <td style={{ padding: 8, textAlign: 'right' }}>
                        <span>{o.status}</span>
                        {o.status === 'PENDING' && (
                          <button
                            type="button"
                            onClick={() => void onCancel(o.id)}
                            style={{ marginLeft: 8, padding: '2px 8px', borderRadius: 4, border: '1px solid var(--border-subtle)', backgroundColor: 'transparent', color: 'var(--bearish)', fontSize: '0.75rem' }}
                          >
                            Cancel
                          </button>
                        )}
                      </td>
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
