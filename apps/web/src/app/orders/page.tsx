'use client';

import { useEffect, useMemo, useState } from 'react';
import { PaperAccountDto, PaperOrderDto } from '@atp/types';
import { Card, LoadingState } from '../../components/ui/Primitives';
import { apiClient } from '../../lib/api';

function fmt2(n: number): string {
  return n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

const istDay = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

export default function OrdersPage() {
  const [account, setAccount] = useState<PaperAccountDto | null>(null);
  const [scope, setScope] = useState<'ACTIVE' | 'ALL'>('ACTIVE');
  const [orders, setOrders] = useState<PaperOrderDto[]>([]);
  const [tab, setTab] = useState<'ALL' | 'OPEN' | 'WAITING' | 'FILLED' | 'CANCELLED'>('ALL');
  const [sourceFilter, setSourceFilter] = useState<'ALL' | 'AI_RADAR' | 'AI_ZTH' | 'MANUAL'>('ALL');
  const [loading, setLoading] = useState(true);

  async function load(targetScope: 'ACTIVE' | 'ALL' = scope) {
    setLoading(true);
    try {
      const accRes = await apiClient.listPaperAccounts();
      const savedId = typeof window !== 'undefined' ? window.localStorage.getItem('atp_active_paper_account') : null;
      const acc = accRes.data.find((a) => a.id === savedId) ?? accRes.data[0];
      if (!acc) return;
      setAccount(acc);
      if (targetScope === 'ALL') {
        const allOrd = await Promise.all(accRes.data.map((a) => apiClient.listPaperOrders(a.id).then((r) => r.data).catch(() => [])));
        setOrders(allOrd.flat().sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
      } else {
        const res = await apiClient.listPaperOrders(acc.id);
        setOrders(res.data);
      }
    } catch {
      // Signed out
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load(scope);
  }, [scope]);

  const filtered = useMemo(() => {
    return orders.filter((o) => {
      if (tab === 'OPEN' || tab === 'WAITING') {
        if (o.status !== 'PENDING') return false;
      } else if (tab !== 'ALL' && o.status !== tab) {
        return false;
      }
      if (sourceFilter === 'AI_RADAR' && (!o.why || (o.why.strategy ?? '').toUpperCase().includes('ZTH'))) return false;
      if (sourceFilter === 'AI_ZTH' && !(o.why?.strategy ?? '').toUpperCase().includes('ZTH')) return false;
      if (sourceFilter === 'MANUAL' && Boolean(o.why)) return false;
      return true;
    });
  }, [orders, tab, sourceFilter]);

  async function onCancel(orderId: string) {
    if (!account) return;
    await apiClient.cancelPaperOrder(orderId).catch(() => {});
    await load();
  }

  return (
    <div style={{ display: 'grid', gap: 20 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginBottom: 4 }}>Home &rsaquo; Orders</div>
          <h1 style={{ margin: 0, fontSize: '1.75rem', fontWeight: 500 }}>Orders</h1>
          <div style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)', marginTop: 4 }}>
            Live paper order book with linked Stop-Loss, Target &amp; Trailing SL protection
          </div>
        </div>
        <div style={{ display: 'inline-flex', borderRadius: 8, border: '1px solid var(--border-subtle)', overflow: 'hidden' }}>
          {(['ACTIVE', 'ALL'] as const).map((sc) => (
            <button
              key={sc}
              type="button"
              onClick={() => setScope(sc)}
              style={{
                height: 32,
                padding: '0 12px',
                border: 'none',
                backgroundColor: scope === sc ? 'var(--bg-elevated)' : 'transparent',
                color: scope === sc ? 'var(--text-primary)' : 'var(--text-secondary)',
                fontSize: '0.8125rem',
              }}
            >
              {sc === 'ACTIVE' ? (account?.name ?? 'Active portfolio') : 'All portfolios'}
            </button>
          ))}
        </div>
      </div>

      {account && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10 }} className="tabular-nums">
          <div style={{ padding: 12, borderRadius: 10, backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}>
            <div style={{ fontSize: '0.6875rem', color: 'var(--text-secondary)' }}>AVAILABLE BALANCE</div>
            <div style={{ fontSize: '1.125rem', fontWeight: 500, marginTop: 2 }}>₹{fmt2(account.cashBalance)}</div>
          </div>
          <div style={{ padding: 12, borderRadius: 10, backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}>
            <div style={{ fontSize: '0.6875rem', color: 'var(--text-secondary)' }}>INITIAL CAPITAL</div>
            <div style={{ fontSize: '1.125rem', fontWeight: 500, marginTop: 2 }}>₹{fmt2(account.initialBalance)}</div>
          </div>
          <div style={{ padding: 12, borderRadius: 10, backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}>
            <div style={{ fontSize: '0.6875rem', color: 'var(--text-secondary)' }}>TOTAL REALIZED P&amp;L</div>
            <div style={{ fontSize: '1.125rem', fontWeight: 500, marginTop: 2, color: account.realizedPnl >= 0 ? 'var(--bullish)' : 'var(--bearish)' }}>
              {account.realizedPnl >= 0 ? '+' : ''}₹{fmt2(account.realizedPnl)}
            </div>
          </div>
          <div style={{ padding: 12, borderRadius: 10, backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}>
            <div style={{ fontSize: '0.6875rem', color: 'var(--text-secondary)' }}>CHARGES PAID</div>
            <div style={{ fontSize: '1.125rem', fontWeight: 500, marginTop: 2 }}>₹{fmt2(account.totalChargesPaid)}</div>
          </div>
        </div>
      )}

      <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {(['ALL', 'WAITING', 'OPEN', 'FILLED', 'CANCELLED'] as const).map((t) => (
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
              {t === 'WAITING' ? `Waiting mode (${orders.filter((o) => o.status === 'PENDING').length})` : t}
            </button>
          ))}
        </div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {(['ALL', 'AI_RADAR', 'AI_ZTH', 'MANUAL'] as const).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setSourceFilter(s)}
              style={{
                height: 30,
                padding: '0 10px',
                borderRadius: 6,
                border: `1px solid ${sourceFilter === s ? 'var(--border-strong)' : 'var(--border-subtle)'}`,
                backgroundColor: sourceFilter === s ? 'var(--bg-elevated)' : 'transparent',
                color: sourceFilter === s ? 'var(--text-primary)' : 'var(--text-secondary)',
                fontSize: '0.75rem',
              }}
            >
              {s === 'ALL' ? 'All Sources' : s === 'AI_RADAR' ? 'AI Radar' : s === 'AI_ZTH' ? 'AI - ZTH' : 'Manual'}
            </button>
          ))}
        </div>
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
                      <td style={{ padding: 8, textAlign: 'right' }}>{o.requestedQuantity ? `${o.quantity} of ${o.requestedQuantity}` : o.quantity}</td>
                      <td style={{ padding: 8, textAlign: 'right' }}>₹{fmt2(o.fillPrice ?? o.requestedPrice)}</td>
                      <td style={{ padding: 8, textAlign: 'right', color: 'var(--text-secondary)' }}>
                        {o.stopLoss || o.targetPrice
                          ? `SL ₹${o.stopLoss ? fmt2(o.stopLoss) : '—'} · T ₹${o.targetPrice ? fmt2(o.targetPrice) : '—'}`
                          : '—'}
                      </td>
                      <td style={{ padding: 8, textAlign: 'right' }}>
                        <span>{o.status}</span>
                        {o.status === 'PENDING' && istDay(new Date(o.createdAt)) < istDay(new Date()) && (
                          <span style={{ marginLeft: 6, fontSize: '0.6875rem', color: 'var(--text-muted)' }}>past its day, will not fill</span>
                        )}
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
