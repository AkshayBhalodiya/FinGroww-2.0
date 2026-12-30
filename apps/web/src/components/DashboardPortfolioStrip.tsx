'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { PaperAccountDto, PaperOrderDto, PaperPositionDto } from '@atp/types';
import { Card } from './ui/Primitives';
import { apiClient } from '../lib/api';

function fmt2(n: number): string {
  return n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function DashboardPortfolioStrip() {
  const [accounts, setAccounts] = useState<PaperAccountDto[]>([]);
  const [orders, setOrders] = useState<PaperOrderDto[]>([]);
  const [positions, setPositions] = useState<PaperPositionDto[]>([]);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const accRes = await apiClient.listPaperAccounts();
        if (!alive || accRes.data.length === 0) return;
        setAccounts(accRes.data);
        const primary = accRes.data[0];
        const [ordRes, posRes] = await Promise.all([
          apiClient.listPaperOrders(primary.id),
          apiClient.listPaperPositions(primary.id),
        ]);
        if (!alive) return;
        setOrders(ordRes.data.slice(0, 6));
        setPositions(posRes.data.filter((p) => p.quantity > 0));
      } catch {
        // Signed-out or unavailable: stay hidden cleanly
      }
    };
    void load();
    const timer = setInterval(() => void load(), 15_000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, []);

  if (accounts.length === 0) return null;

  const primary = accounts[0];
  const invested = positions.reduce((a, p) => a + p.averagePrice * p.quantity, 0);
  const openMtm = positions.reduce((a, p) => a + ((p.lastPrice ?? p.averagePrice) - p.averagePrice) * p.quantity, 0);
  const totalEquity = primary.cashBalance + invested + openMtm;
  const totalPnl = primary.realizedPnl + openMtm;
  const totalPnlPct = primary.initialBalance > 0 ? (totalPnl / primary.initialBalance) * 100 : 0;

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12 }} className="tabular-nums">
        <div style={{ padding: 16, borderRadius: 12, backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', display: 'grid', gap: 4 }}>
          <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>Available balance</span>
          <span style={{ fontSize: '1.375rem', fontWeight: 500 }}>₹{fmt2(primary.cashBalance)}</span>
          <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Total equity ₹{fmt2(totalEquity)}</span>
        </div>
        <div style={{ padding: 16, borderRadius: 12, backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', display: 'grid', gap: 4 }}>
          <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>Currently invested</span>
          <span style={{ fontSize: '1.375rem', fontWeight: 500 }}>₹{fmt2(invested)}</span>
          <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{positions.length} open positions</span>
        </div>
        <div style={{ padding: 16, borderRadius: 12, backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', display: 'grid', gap: 4 }}>
          <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>Total P&amp;L</span>
          <span style={{ fontSize: '1.375rem', fontWeight: 500, color: totalPnl >= 0 ? 'var(--bullish)' : 'var(--bearish)' }}>
            {totalPnl >= 0 ? '+' : ''}₹{fmt2(totalPnl)}
          </span>
          <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
            {totalPnlPct >= 0 ? '+' : ''}{totalPnlPct.toFixed(2)}% · Booked ₹{fmt2(primary.realizedPnl)}
          </span>
        </div>
        <div style={{ padding: 16, borderRadius: 12, backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', display: 'grid', gap: 4 }}>
          <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>Open MTM</span>
          <span style={{ fontSize: '1.375rem', fontWeight: 500, color: openMtm >= 0 ? 'var(--bullish)' : 'var(--bearish)' }}>
            {openMtm >= 0 ? '+' : ''}₹{fmt2(openMtm)}
          </span>
          <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
            Charges paid ₹{fmt2(primary.totalChargesPaid)}
          </span>
        </div>
      </div>

      {orders.length > 0 && (
        <Card title="Recent paper orders" subtitle={`${primary.name} · Latest ${orders.length} orders`}>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8125rem' }} className="tabular-nums">
              <thead>
                <tr style={{ borderBottom: '1px solid var(--border-subtle)', color: 'var(--text-secondary)' }}>
                  <th style={{ padding: 8, textAlign: 'left', fontWeight: 500 }}>TIME</th>
                  <th style={{ padding: 8, textAlign: 'left', fontWeight: 500 }}>SYMBOL</th>
                  <th style={{ padding: 8, textAlign: 'left', fontWeight: 500 }}>SIDE</th>
                  <th style={{ padding: 8, textAlign: 'right', fontWeight: 500 }}>QTY</th>
                  <th style={{ padding: 8, textAlign: 'right', fontWeight: 500 }}>FILL PRICE</th>
                  <th style={{ padding: 8, textAlign: 'right', fontWeight: 500 }}>STATE</th>
                </tr>
              </thead>
              <tbody>
                {orders.map((o) => (
                  <tr key={o.id} style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                    <td style={{ padding: 8, color: 'var(--text-secondary)' }}>
                      {new Date(o.createdAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
                    </td>
                    <td style={{ padding: 8, fontWeight: 500 }}>{o.symbol}</td>
                    <td style={{ padding: 8, color: o.side === 'BUY' ? 'var(--bullish)' : 'var(--bearish)' }}>{o.side}</td>
                    <td style={{ padding: 8, textAlign: 'right' }}>{o.quantity}</td>
                    <td style={{ padding: 8, textAlign: 'right' }}>₹{fmt2(o.fillPrice ?? o.requestedPrice)}</td>
                    <td style={{ padding: 8, textAlign: 'right', color: o.status === 'FILLED' ? 'var(--bullish)' : 'var(--text-secondary)' }}>
                      {o.status}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div style={{ marginTop: 8, textAlign: 'right' }}>
            <Link href="/orders" style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)', textDecoration: 'underline' }}>
              View all orders &amp; bracket OCO
            </Link>
          </div>
        </Card>
      )}
    </div>
  );
}
