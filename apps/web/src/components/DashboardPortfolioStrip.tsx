'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Activity, Briefcase, TrendingUp, Wallet } from 'lucide-react';
import { PaperAccountDto, PaperOrderDto, PaperPerformanceDto, PaperPositionDto } from '@atp/types';
import { Card } from './ui/Primitives';
import { useLiveMarket } from './AppShell';
import { apiClient } from '../lib/api';

function fmt2(n: number): string {
  return n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

const istDay = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

/** Profit or loss from trades closed today. The curve holds running totals, so subtract yesterday's last one. */
function bookedToday(curve: PaperPerformanceDto['equityCurve']): number {
  const today = istDay(new Date());
  const before = curve.filter((point) => istDay(new Date(point.at)) < today);
  return (curve[curve.length - 1]?.netPnl ?? 0) - (before[before.length - 1]?.netPnl ?? 0);
}

interface AccountData {
  positions: PaperPositionDto[];
  today: number;
}

function getSourceBadge(o: PaperOrderDto): { label: string; color: string; bg: string } {
  const strat = (o.why?.strategy ?? '').toUpperCase();
  if (strat.includes('ZTH')) return { label: 'AI - ZTH', color: '#c084fc', bg: 'rgba(192,132,252,0.14)' };
  if (o.why) return { label: 'AI Radar', color: '#60a5fa', bg: 'rgba(96,165,250,0.14)' };
  return { label: 'Manual', color: 'var(--text-secondary)', bg: 'var(--bg-elevated)' };
}

export function DashboardPortfolioStrip({ rightColumn }: { rightColumn?: React.ReactNode }) {
  const { overview } = useLiveMarket();
  const [accounts, setAccounts] = useState<PaperAccountDto[]>([]);
  const [activeId, setActiveId] = useState<string>('');
  const [orders, setOrders] = useState<PaperOrderDto[]>([]);
  const [byAccount, setByAccount] = useState<Record<string, AccountData>>({});

  const load = useCallback(async (overrideId?: string) => {
    try {
      const accRes = await apiClient.listPaperAccounts();
      if (accRes.data.length === 0) return;
      setAccounts(accRes.data);
      const storedId =
        overrideId ??
        (typeof window !== 'undefined' ? window.localStorage.getItem('atp_active_paper_account') ?? undefined : undefined);
      const primary = accRes.data.find((a) => a.id === storedId) ?? accRes.data[0];
      setActiveId(primary.id);
      const [ordRes, entries] = await Promise.all([
        apiClient.listPaperOrders(primary.id),
        Promise.all(
          accRes.data.map(async (a) => {
            const [pos, perf] = await Promise.all([apiClient.listPaperPositions(a.id), apiClient.getPaperPerformance(a.id)]);
            const data: AccountData = {
              positions: pos.data.filter((p) => p.quantity > 0),
              today: bookedToday(perf.data.equityCurve),
            };
            return [a.id, data] as const;
          }),
        ),
      ]);
      setOrders(ordRes.data.slice(0, 6));
      setByAccount(Object.fromEntries(entries));
    } catch {
      // Signed-out or unavailable: stay hidden cleanly
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), 15_000);
    return () => clearInterval(timer);
  }, [load]);

  const ltpMap = useMemo(() => {
    const map = new Map<string, { lastPrice: number; changePercent: number }>();
    for (const s of overview?.stocks ?? []) {
      map.set(s.symbol.toUpperCase(), { lastPrice: s.lastPrice, changePercent: s.changePercent });
    }
    return map;
  }, [overview]);

  const primary = accounts.find((a) => a.id === activeId) ?? accounts[0] ?? null;

  if (!primary) {
    return rightColumn ? (
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 16 }}>{rightColumn}</div>
    ) : null;
  }

  // Derivatives arrive priced by the server; shares are priced from the live overview.
  const figures = (accountId: string) => {
    const data = byAccount[accountId];
    if (!data) return null;
    const invested = data.positions.reduce((a, p) => a + p.averagePrice * p.quantity, 0);
    const openMtm = data.positions.reduce((a, p) => {
      const price = p.lastPrice ?? ltpMap.get(p.symbol.toUpperCase())?.lastPrice ?? p.averagePrice;
      return a + (price - p.averagePrice) * p.quantity;
    }, 0);
    return { invested, openMtm, today: data.today + openMtm, open: data.positions.length };
  };
  const { invested, openMtm, today, open } = figures(primary.id) ?? { invested: 0, openMtm: 0, today: 0, open: 0 };
  const totalEquity = primary.cashBalance + invested + openMtm;
  const totalPnl = primary.realizedPnl + openMtm;
  const totalPnlPct = primary.initialBalance > 0 ? (totalPnl / primary.initialBalance) * 100 : 0;

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      {/* 4 KPI Cards — matching pedhi.in/app */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 12 }} className="tabular-nums">
        <div style={{ padding: 16, borderRadius: 12, backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', display: 'grid', gap: 6 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>Available balance</span>
            <span style={{ width: 26, height: 26, borderRadius: 6, backgroundColor: 'var(--bg-elevated)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-secondary)' }}>
              <Wallet size={14} strokeWidth={1.5} />
            </span>
          </div>
          <span style={{ fontSize: '1.375rem', fontWeight: 500 }}>₹{fmt2(primary.cashBalance)}</span>
          <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
            {primary.name} · Value ₹{fmt2(totalEquity)}
          </span>
        </div>

        <div style={{ padding: 16, borderRadius: 12, backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', display: 'grid', gap: 6 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>Currently invested</span>
            <span style={{ width: 26, height: 26, borderRadius: 6, backgroundColor: 'var(--bg-elevated)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', color: '#60a5fa' }}>
              <Briefcase size={14} strokeWidth={1.5} />
            </span>
          </div>
          <span style={{ fontSize: '1.375rem', fontWeight: 500 }}>₹{fmt2(invested)}</span>
          <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
            {open} open · Holdings ₹{fmt2(invested + openMtm)}
          </span>
        </div>

        <div style={{ padding: 16, borderRadius: 12, backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', display: 'grid', gap: 6 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>Total P&amp;L</span>
            <span style={{ width: 26, height: 26, borderRadius: 6, backgroundColor: 'rgba(76,195,138,0.12)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', color: 'var(--bullish)' }}>
              <TrendingUp size={14} strokeWidth={1.5} />
            </span>
          </div>
          <span style={{ fontSize: '1.375rem', fontWeight: 500, color: totalPnl >= 0 ? 'var(--bullish)' : 'var(--bearish)' }}>
            {totalPnl >= 0 ? '+' : ''}₹{fmt2(totalPnl)}
          </span>
          <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
            {totalPnlPct >= 0 ? '+' : ''}{totalPnlPct.toFixed(2)}% · Booked {primary.realizedPnl >= 0 ? '+' : ''}₹{fmt2(primary.realizedPnl)}
          </span>
        </div>

        <div style={{ padding: 16, borderRadius: 12, backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', display: 'grid', gap: 6 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>Today P&amp;L</span>
            <span style={{ width: 26, height: 26, borderRadius: 6, backgroundColor: 'rgba(76,195,138,0.12)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', color: 'var(--bullish)' }}>
              <Activity size={14} strokeWidth={1.5} />
            </span>
          </div>
          <span style={{ fontSize: '1.375rem', fontWeight: 500, color: today >= 0 ? 'var(--bullish)' : 'var(--bearish)' }}>
            {today >= 0 ? '+' : ''}₹{fmt2(today)}
          </span>
          <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
            Open MTM ₹{fmt2(openMtm)} now
          </span>
        </div>
      </div>

      {/* Main 2-Column Dashboard Grid: Left (Recent Orders + All Portfolios), Right (Gainers + Losers) */}
      <div style={{ display: 'grid', gridTemplateColumns: rightColumn ? 'minmax(0, 2fr) minmax(300px, 1fr)' : '1fr', gap: 16, alignItems: 'start' }}>
        <div style={{ display: 'grid', gap: 16 }}>
          <Card
            title={`Recent orders · ${primary.name}`}
            subtitle={`Latest ${orders.length} orders`}
          >
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 8 }}>
              <Link href="/orders" style={{ color: '#60a5fa', textDecoration: 'none', fontSize: '0.8125rem' }}>
                View all →
              </Link>
            </div>
            {orders.length === 0 ? (
              <div style={{ fontSize: '0.8125rem', color: 'var(--text-muted)', padding: '8px 0' }}>
                No recent orders for {primary.name} yet.
              </div>
            ) : (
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
                    {orders.map((o) => {
                      const badge = getSourceBadge(o);
                      const baseSym = o.symbol.split('-')[0].toUpperCase();
                      const quote = ltpMap.get(baseSym);
                      const isCancelled = o.status === 'CANCELLED' || o.status === 'REJECTED';
                      return (
                        <tr key={o.id} style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                          <td style={{ padding: 8, color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>
                            {new Date(o.createdAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })},{' '}
                            {new Date(o.createdAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
                          </td>
                          <td style={{ padding: 8 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                              <span style={{ fontWeight: 500 }}>{o.symbol}</span>
                              <span style={{ fontSize: '0.6875rem', padding: '1px 6px', borderRadius: 4, backgroundColor: badge.bg, color: badge.color }}>
                                {badge.label}
                              </span>
                            </div>
                            {quote && (
                              <div style={{ fontSize: '0.6875rem', color: 'var(--text-muted)', marginTop: 2 }}>
                                LTP ₹{fmt2(quote.lastPrice)}{' '}
                                <span style={{ color: quote.changePercent >= 0 ? 'var(--bullish)' : 'var(--bearish)' }}>
                                  {quote.changePercent >= 0 ? '+' : ''}{quote.changePercent.toFixed(2)}%
                                </span>
                              </div>
                            )}
                          </td>
                          <td style={{ padding: 8, fontWeight: 500, color: o.side === 'BUY' ? 'var(--bullish)' : 'var(--bearish)' }}>{o.side}</td>
                          <td style={{ padding: 8, textAlign: 'right' }}>{o.requestedQuantity ? `${o.quantity} of ${o.requestedQuantity}` : o.quantity}</td>
                          <td style={{ padding: 8, textAlign: 'right' }}>{isCancelled ? '—' : `₹${fmt2(o.fillPrice ?? o.requestedPrice)}`}</td>
                          <td style={{ padding: 8, textAlign: 'right' }}>
                            <span
                              style={{
                                fontSize: '0.6875rem',
                                padding: '2px 8px',
                                borderRadius: 999,
                                backgroundColor: o.status === 'FILLED' ? 'rgba(76,195,138,0.14)' : 'var(--bg-elevated)',
                                color: o.status === 'FILLED' ? 'var(--bullish)' : 'var(--text-secondary)',
                              }}
                            >
                              {o.status}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <Card
            title="All portfolios"
            subtitle="Click a row to switch active portfolio"
          >
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 8 }}>
              <Link href="/portfolios" style={{ color: '#60a5fa', textDecoration: 'none', fontSize: '0.8125rem' }}>
                Manage →
              </Link>
            </div>
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8125rem' }} className="tabular-nums">
                <thead>
                  <tr style={{ borderBottom: '1px solid var(--border-subtle)', color: 'var(--text-secondary)' }}>
                    <th style={{ padding: 8, textAlign: 'left', fontWeight: 500 }}>PORTFOLIO</th>
                    <th style={{ padding: 8, textAlign: 'right', fontWeight: 500 }}>AVAILABLE</th>
                    <th style={{ padding: 8, textAlign: 'right', fontWeight: 500 }}>INVESTED</th>
                    <th style={{ padding: 8, textAlign: 'right', fontWeight: 500 }}>TODAY P&amp;L</th>
                    <th style={{ padding: 8, textAlign: 'right', fontWeight: 500 }}>TOTAL P&amp;L</th>
                    <th style={{ padding: 8, textAlign: 'right', fontWeight: 500 }}>POSITIONS</th>
                  </tr>
                </thead>
                <tbody>
                  {accounts.map((acc) => {
                    const isPrimary = acc.id === primary.id;
                    const row = figures(acc.id);
                    const accTotalPnl = acc.realizedPnl + (row?.openMtm ?? 0);
                    const accPct = acc.initialBalance > 0 ? (accTotalPnl / acc.initialBalance) * 100 : 0;
                    return (
                      <tr
                        key={acc.id}
                        onClick={() => {
                          if (typeof window !== 'undefined') window.localStorage.setItem('atp_active_paper_account', acc.id);
                          void load(acc.id);
                        }}
                        style={{
                          borderBottom: '1px solid var(--border-subtle)',
                          cursor: 'pointer',
                          backgroundColor: isPrimary ? 'var(--bg-elevated)' : 'transparent',
                        }}
                      >
                        <td style={{ padding: 8, fontWeight: 500 }}>{acc.name}</td>
                        <td style={{ padding: 8, textAlign: 'right' }}>₹{fmt2(acc.cashBalance)}</td>
                        <td style={{ padding: 8, textAlign: 'right' }}>{row ? `₹${fmt2(row.invested)}` : '—'}</td>
                        <td style={{ padding: 8, textAlign: 'right', color: (row?.today ?? 0) >= 0 ? 'var(--bullish)' : 'var(--bearish)' }}>
                          {row ? `${row.today >= 0 ? '+' : ''}₹${fmt2(row.today)}` : '—'}
                        </td>
                        <td style={{ padding: 8, textAlign: 'right', color: accTotalPnl >= 0 ? 'var(--bullish)' : 'var(--bearish)' }}>
                          {accTotalPnl >= 0 ? '+' : ''}₹{fmt2(accTotalPnl)} ({accPct >= 0 ? '+' : ''}{accPct.toFixed(2)}%)
                        </td>
                        <td style={{ padding: 8, textAlign: 'right' }}>{row ? row.open : '—'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        </div>

        {rightColumn && <div style={{ display: 'grid', gap: 16 }}>{rightColumn}</div>}
      </div>
    </div>
  );
}
