'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Activity, Briefcase, TrendingUp, Wallet } from 'lucide-react';
import { PaperAccountDto, PaperOrderDto, PaperPositionDto, paperSymbolLabel } from '@atp/types';
import { Card } from './ui/Primitives';
import { useLiveMarket } from './AppShell';
import { apiClient } from '../lib/api';
import { dayPnl } from '../lib/day-pnl';
import { holdingRows } from '../lib/holdings';

function fmt2(n: number): string {
  return n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

interface AccountData {
  positions: PaperPositionDto[];
  orders: PaperOrderDto[];
}

// The server names where each order came from.
function sourceColor(source: string): { color: string; bg: string } {
  if (source === 'Manual') return { color: 'var(--text-secondary)', bg: 'var(--bg-elevated)' };
  if (source.includes('ZTH')) return { color: '#c084fc', bg: 'rgba(192,132,252,0.14)' };
  return { color: '#60a5fa', bg: 'rgba(96,165,250,0.14)' };
}

export function DashboardPortfolioStrip({ rightColumn }: { rightColumn?: React.ReactNode }) {
  const { overview } = useLiveMarket();
  const [accounts, setAccounts] = useState<PaperAccountDto[]>([]);
  const [activeId, setActiveId] = useState<string>('');
  const [orders, setOrders] = useState<PaperOrderDto[]>([]);
  const [byAccount, setByAccount] = useState<Record<string, AccountData>>({});
  const [quotes, setQuotes] = useState<Record<string, { price: number; changePercent?: number }>>({});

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
      const entries = await Promise.all(
        accRes.data.map(async (a) => {
          const [pos, ord] = await Promise.all([apiClient.listPaperPositions(a.id), apiClient.listPaperOrders(a.id)]);
          const data: AccountData = { positions: pos.data.filter((p) => p.quantity > 0), orders: ord.data };
          return [a.id, data] as const;
        }),
      );
      const all = Object.fromEntries(entries);
      setOrders(all[primary.id].orders.slice(0, 6));
      setByAccount(all);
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

  // Contracts are not in the share snapshot, so their listed orders are quoted one by one.
  const unquoted = [...new Set(orders.map((o) => o.symbol))].filter((s) => s.includes('-') && !ltpMap.has(s.toUpperCase())).join(',');
  useEffect(() => {
    if (!unquoted) return;
    const fetchQuotes = () =>
      unquoted.split(',').forEach((symbol) => {
        apiClient
          .getPaperQuote(symbol)
          .then((res) => setQuotes((q) => ({ ...q, [symbol]: res.data })))
          .catch(() => {});
      });
    fetchQuotes();
    const timer = setInterval(fetchQuotes, 15_000);
    return () => clearInterval(timer);
  }, [unquoted]);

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
    const priceNow = (symbol: string) =>
      data.positions.find((p) => p.symbol === symbol)?.lastPrice ?? ltpMap.get(symbol.toUpperCase())?.lastPrice;
    const previousClose = (symbol: string) => {
      const quote = ltpMap.get(symbol.toUpperCase());
      return quote ? quote.lastPrice / (1 + quote.changePercent / 100) : undefined;
    };
    const openMtm = data.positions.reduce((a, p) => a + ((priceNow(p.symbol) ?? p.averagePrice) - p.averagePrice) * p.quantity, 0);
    // A future ties up its margin only.
    const invested = holdingRows(data.positions, [], priceNow).reduce((a, r) => a + r.invested, 0);
    const day = dayPnl(data.orders, priceNow, previousClose);
    return { invested, openMtm, today: day.amount, approximate: day.approximate, open: data.positions.length };
  };
  const { invested, openMtm, today, approximate, open } = figures(primary.id) ?? { invested: 0, openMtm: 0, today: 0, approximate: false, open: 0 };
  const totalEquity = primary.cashBalance + invested + openMtm;
  // Value now against the cash put in, so every charge paid is counted.
  const totalPnl = totalEquity - primary.initialBalance;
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
            {totalPnlPct >= 0 ? '+' : ''}{totalPnlPct.toFixed(2)}% · Booked {totalPnl - openMtm >= 0 ? '+' : ''}₹{fmt2(totalPnl - openMtm)}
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
            Open MTM ₹{fmt2(openMtm)} now{approximate ? ' · includes earlier days for some' : ''}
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
                      const source = o.source ?? 'Manual';
                      const badge = sourceColor(source);
                      const quote = ltpMap.get(o.symbol.toUpperCase());
                      const contract = quote ? undefined : quotes[o.symbol];
                      const last = quote ? { price: quote.lastPrice, changePercent: quote.changePercent } : contract;
                      const isCancelled = o.status === 'CANCELLED' || o.status === 'REJECTED';
                      return (
                        <tr key={o.id} style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                          <td style={{ padding: 8, color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>
                            {new Date(o.createdAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })},{' '}
                            {new Date(o.createdAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
                          </td>
                          <td style={{ padding: 8 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                              <span style={{ fontWeight: 500 }}>{paperSymbolLabel(o.symbol)}</span>
                              <span style={{ fontSize: '0.6875rem', padding: '1px 6px', borderRadius: 4, backgroundColor: badge.bg, color: badge.color }}>
                                {source}
                              </span>
                            </div>
                            {last && (
                              <div style={{ fontSize: '0.6875rem', color: 'var(--text-muted)', marginTop: 2 }}>
                                LTP ₹{fmt2(last.price)}{' '}
                                {last.changePercent !== undefined && (
                                  <span style={{ color: last.changePercent >= 0 ? 'var(--bullish)' : 'var(--bearish)' }}>
                                    {last.changePercent >= 0 ? '+' : ''}{last.changePercent.toFixed(2)}%
                                  </span>
                                )}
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
                    const accTotalPnl = row ? acc.cashBalance + row.invested + row.openMtm - acc.initialBalance : acc.realizedPnl;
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
