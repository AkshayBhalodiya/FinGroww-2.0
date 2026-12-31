'use client';

import { useEffect, useMemo, useState } from 'react';
import { PaperAccountDto, PaperOrderDto, PaperPerformanceDto } from '@atp/types';
import { Card, LoadingState } from '../../components/ui/Primitives';
import { apiClient } from '../../lib/api';

function fmt2(n: number): string {
  return n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

interface ClosedRow {
  symbol: string;
  service: 'AI_RADAR' | 'AI_ZTH' | 'MANUAL';
  quantity: number;
  buyPrice: number;
  sellPrice: number;
  pnl: number;
  charges: number;
  exitReason: string;
  soldAt: string;
}

export default function PerformancePage() {
  const [accounts, setAccounts] = useState<PaperAccountDto[]>([]);
  const [selectedAccId, setSelectedAccId] = useState<string>('');
  const [perf, setPerf] = useState<PaperPerformanceDto | null>(null);
  const [orders, setOrders] = useState<PaperOrderDto[]>([]);
  const [timeframe, setTimeframe] = useState<'TODAY' | '7D' | '30D' | 'ALL'>('ALL');
  const [serviceFilter, setServiceFilter] = useState<'ALL' | 'AI_RADAR' | 'AI_ZTH' | 'MANUAL'>('ALL');
  const [loading, setLoading] = useState(true);

  async function loadPerf(overrideId?: string) {
    setLoading(true);
    try {
      const accRes = await apiClient.listPaperAccounts();
      setAccounts(accRes.data);
      const savedId =
        overrideId ??
        (typeof window !== 'undefined' ? window.localStorage.getItem('atp_active_paper_account') ?? undefined : undefined);
      const acc = accRes.data.find((a) => a.id === savedId) ?? accRes.data[0];
      if (!acc) return;
      setSelectedAccId(acc.id);
      const [perfRes, ordRes] = await Promise.all([
        apiClient.getPaperPerformance(acc.id),
        apiClient.listPaperOrders(acc.id),
      ]);
      setPerf(perfRes.data);
      setOrders(ordRes.data);
    } catch {
      // Signed out
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadPerf();
  }, []);

  const account = accounts.find((a) => a.id === selectedAccId) ?? accounts[0] ?? null;

  const closedTrades = useMemo<ClosedRow[]>(() => {
    const filled = [...orders].filter((o) => o.status === 'FILLED').sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    const lots = new Map<string, Array<{ qty: number; price: number; charges: number; service: 'AI_RADAR' | 'AI_ZTH' | 'MANUAL' }>>();
    const out: ClosedRow[] = [];
    for (const o of filled) {
      const px = o.fillPrice ?? o.requestedPrice;
      const strat = (o.why?.strategy ?? '').toUpperCase();
      const service: 'AI_RADAR' | 'AI_ZTH' | 'MANUAL' = strat.includes('ZTH') ? 'AI_ZTH' : o.why ? 'AI_RADAR' : 'MANUAL';
      if (o.side === 'BUY') {
        const q = lots.get(o.symbol) ?? [];
        q.push({ qty: o.quantity, price: px, charges: o.charges, service });
        lots.set(o.symbol, q);
      } else {
        const q = lots.get(o.symbol) ?? [];
        let rem = o.quantity;
        while (rem > 0 && q.length > 0) {
          const head = q[0];
          const take = Math.min(rem, head.qty);
          const chg = o.charges * (take / o.quantity) + head.charges * (take / head.qty);
          const pnl = (px - head.price) * take - chg;
          out.push({
            symbol: o.symbol,
            service: head.service,
            quantity: take,
            buyPrice: head.price,
            sellPrice: px,
            pnl,
            charges: chg,
            exitReason: o.exitReason ?? 'MANUAL_EXIT',
            soldAt: o.createdAt,
          });
          head.qty -= take;
          rem -= take;
          if (head.qty <= 0) q.shift();
        }
      }
    }
    return out;
  }, [orders]);

  const filteredTrades = useMemo(() => {
    const now = Date.now();
    const cutoff =
      timeframe === 'TODAY'
        ? new Date(new Date().setHours(0, 0, 0, 0)).getTime()
        : timeframe === '7D'
          ? now - 7 * 86_400_000
          : timeframe === '30D'
            ? now - 30 * 86_400_000
            : 0;
    return closedTrades.filter((t) => {
      if (cutoff > 0 && new Date(t.soldAt).getTime() < cutoff) return false;
      if (serviceFilter !== 'ALL' && t.service !== serviceFilter) return false;
      return true;
    });
  }, [closedTrades, timeframe, serviceFilter]);

  const metrics = useMemo(() => {
    const wins = filteredTrades.filter((t) => t.pnl > 0);
    const losses = filteredTrades.filter((t) => t.pnl <= 0);
    const grossWin = wins.reduce((a, b) => a + b.pnl, 0);
    const grossLoss = Math.abs(losses.reduce((a, b) => a + b.pnl, 0));
    const netPnl = filteredTrades.reduce((a, b) => a + b.pnl, 0);
    const winRate = filteredTrades.length > 0 ? (wins.length / filteredTrades.length) * 100 : 0;
    const profitFactor = grossLoss > 0 ? grossWin / grossLoss : grossWin > 0 ? 99 : 0;
    const charges = filteredTrades.reduce((a, b) => a + b.charges, 0);
    const expectancy = filteredTrades.length > 0 ? netPnl / filteredTrades.length : 0;
    const avgWin = wins.length > 0 ? grossWin / wins.length : 0;
    const avgLoss = losses.length > 0 ? grossLoss / losses.length : 0;
    return { wins: wins.length, losses: losses.length, netPnl, winRate, profitFactor, charges, expectancy, avgWin, avgLoss };
  }, [filteredTrades]);

  function onDownloadCsv() {
    if (!account) return;
    const header = 'Symbol,Qty,BuyPrice,SellPrice,NetPnL,Charges,ExitReason,SoldAt\n';
    const rows = filteredTrades
      .map((t) => `${t.symbol},${t.quantity},${t.buyPrice},${t.sellPrice},${t.pnl.toFixed(2)},${t.charges.toFixed(2)},${t.exitReason},${t.soldAt}`)
      .join('\n');
    const blob = new Blob([header + rows], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `performance-${timeframe.toLowerCase()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function onDownloadExcel() {
    if (!account) return;
    const header = 'Symbol\tQty\tBuyPrice\tSellPrice\tNetPnL\tCharges\tExitReason\tSoldAt\n';
    const rows = filteredTrades
      .map((t) => `${t.symbol}\t${t.quantity}\t${t.buyPrice}\t${t.sellPrice}\t${t.pnl.toFixed(2)}\t${t.charges.toFixed(2)}\t${t.exitReason}\t${t.soldAt}`)
      .join('\n');
    const blob = new Blob([header + rows], { type: 'application/vnd.ms-excel;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `performance-${timeframe.toLowerCase()}.xls`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div style={{ display: 'grid', gap: 20 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginBottom: 4 }}>Home &rsaquo; Performance</div>
          <h1 style={{ margin: 0, fontSize: '1.75rem', fontWeight: 500 }}>Performance</h1>
          <div style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)', marginTop: 4 }}>
            {account ? `${account.name} · ${orders.length} total orders · Max DD ₹${fmt2(perf?.maxDrawdown ?? 0)}` : 'Sign in to view paper performance'}
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          {accounts.length > 0 && (
            <select
              value={selectedAccId}
              onChange={(e) => void loadPerf(e.target.value)}
              style={{ height: 32, padding: '0 10px', borderRadius: 8, backgroundColor: 'var(--bg-elevated)', color: 'var(--text-primary)', border: '1px solid var(--border-subtle)', fontSize: '0.8125rem' }}
            >
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>{a.name}</option>
              ))}
            </select>
          )}
          <button
            type="button"
            onClick={() => void loadPerf(selectedAccId)}
            style={{ height: 32, padding: '0 12px', borderRadius: 8, border: '1px solid var(--border-subtle)', backgroundColor: 'var(--bg-elevated)', color: 'var(--text-primary)', fontSize: '0.8125rem' }}
          >
            Refresh
          </button>
          {(['TODAY', '7D', '30D', 'ALL'] as const).map((tf) => (
            <button
              key={tf}
              type="button"
              onClick={() => setTimeframe(tf)}
              style={{
                height: 32,
                padding: '0 12px',
                borderRadius: 8,
                border: `1px solid ${timeframe === tf ? 'var(--border-strong)' : 'var(--border-subtle)'}`,
                backgroundColor: timeframe === tf ? 'var(--bg-elevated)' : 'transparent',
                color: timeframe === tf ? 'var(--text-primary)' : 'var(--text-secondary)',
                fontSize: '0.8125rem',
              }}
            >
              {tf}
            </button>
          ))}
          <button
            type="button"
            onClick={onDownloadCsv}
            style={{
              height: 32,
              padding: '0 12px',
              borderRadius: 8,
              border: '1px solid var(--border-subtle)',
              backgroundColor: 'var(--bg-elevated)',
              color: 'var(--text-primary)',
              fontSize: '0.8125rem',
            }}
          >
            Export CSV
          </button>
          <button
            type="button"
            onClick={onDownloadExcel}
            style={{
              height: 32,
              padding: '0 12px',
              borderRadius: 8,
              border: '1px solid var(--border-subtle)',
              backgroundColor: 'var(--bg-elevated)',
              color: 'var(--text-primary)',
              fontSize: '0.8125rem',
            }}
          >
            Export Excel
          </button>
        </div>
      </div>

      {loading ? (
        <LoadingState label="Loading performance analytics" />
      ) : (
        <>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {(['ALL', 'AI_RADAR', 'AI_ZTH', 'MANUAL'] as const).map((svc) => (
              <button
                key={svc}
                type="button"
                onClick={() => setServiceFilter(svc)}
                style={{
                  height: 30,
                  padding: '0 10px',
                  borderRadius: 6,
                  border: `1px solid ${serviceFilter === svc ? 'var(--border-strong)' : 'var(--border-subtle)'}`,
                  backgroundColor: serviceFilter === svc ? 'var(--bg-elevated)' : 'transparent',
                  color: serviceFilter === svc ? 'var(--text-primary)' : 'var(--text-secondary)',
                  fontSize: '0.75rem',
                }}
              >
                {svc === 'ALL' ? 'All Services' : svc === 'AI_RADAR' ? 'AI Radar' : svc === 'AI_ZTH' ? 'AI - ZTH' : 'Manual'}
              </button>
            ))}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12 }} className="tabular-nums">
            {account && (
              <div style={{ padding: 16, borderRadius: 12, backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}>
                <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>CAPITAL &amp; EQUITY</div>
                <div style={{ fontSize: '1.375rem', fontWeight: 500, marginTop: 4 }}>₹{fmt2(account.cashBalance)}</div>
                <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Base ₹{fmt2(account.initialBalance)}</div>
              </div>
            )}
            <div style={{ padding: 16, borderRadius: 12, backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>Net P&amp;L ({timeframe})</div>
              <div style={{ fontSize: '1.375rem', fontWeight: 500, color: metrics.netPnl >= 0 ? 'var(--bullish)' : 'var(--bearish)', marginTop: 4 }}>
                {metrics.netPnl >= 0 ? '+' : ''}₹{fmt2(metrics.netPnl)}
              </div>
            </div>
            <div style={{ padding: 16, borderRadius: 12, backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>Win Rate</div>
              <div style={{ fontSize: '1.375rem', fontWeight: 500, marginTop: 4 }}>{metrics.winRate.toFixed(1)}%</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{metrics.wins}W / {metrics.losses}L</div>
            </div>
            <div style={{ padding: 16, borderRadius: 12, backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>Profit Factor</div>
              <div style={{ fontSize: '1.375rem', fontWeight: 500, marginTop: 4 }}>{metrics.profitFactor.toFixed(2)}</div>
            </div>
            <div style={{ padding: 16, borderRadius: 12, backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>Total Charges &amp; Expectancy</div>
              <div style={{ fontSize: '1.375rem', fontWeight: 500, marginTop: 4 }}>₹{fmt2(metrics.charges)}</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                Exp {metrics.expectancy >= 0 ? '+' : ''}₹{fmt2(metrics.expectancy)}/trade · Avg W/L ₹{fmt2(metrics.avgWin)} / ₹{fmt2(metrics.avgLoss)}
              </div>
            </div>
          </div>

          {filteredTrades.length > 0 && (() => {
            let cum = 0;
            const points = filteredTrades.map((t, i) => {
              cum += t.pnl;
              return { idx: i, cum };
            });
            const minC = Math.min(0, ...points.map((p) => p.cum));
            const maxC = Math.max(1, ...points.map((p) => p.cum));
            const span = Math.max(1, maxC - minC);
            const poly = points
              .map((p, i) => {
                const x = points.length === 1 ? 150 : (i / (points.length - 1)) * 300;
                const y = 70 - ((p.cum - minC) / span) * 60;
                return `${x.toFixed(1)},${y.toFixed(1)}`;
              })
              .join(' ');
            const byHour = new Map<number, { pnl: number; count: number }>();
            for (const t of filteredTrades) {
              const istHour = new Date(new Date(t.soldAt).getTime() + 5.5 * 3600 * 1000).getUTCHours();
              const prev = byHour.get(istHour) ?? { pnl: 0, count: 0 };
              byHour.set(istHour, { pnl: prev.pnl + t.pnl, count: prev.count + 1 });
            }
            const hours = Array.from(byHour.entries()).sort((a, b) => a[0] - b[0]);
            return (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 16 }}>
                <Card title="Cumulative P&L Curve" subtitle={`Net trajectory across ${points.length} closed trades`}>
                  <svg viewBox="0 0 300 80" style={{ width: '100%', height: 110 }}>
                    <polyline
                      fill="none"
                      stroke={metrics.netPnl >= 0 ? 'var(--bullish)' : 'var(--bearish)'}
                      strokeWidth="2"
                      points={poly}
                    />
                  </svg>
                </Card>
                <Card title="Entry Hour Edge (IST)" subtitle="Realized net P&L grouped by exit hour">
                  <div style={{ display: 'grid', gap: 6 }} className="tabular-nums">
                    {hours.map(([hr, val]) => (
                      <div key={hr} style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 10px', borderRadius: 6, backgroundColor: 'var(--bg-elevated)', fontSize: '0.8125rem' }}>
                        <span>{String(hr).padStart(2, '0')}:00 IST ({val.count} trades)</span>
                        <span style={{ color: val.pnl >= 0 ? 'var(--bullish)' : 'var(--bearish)', fontWeight: 500 }}>
                          {val.pnl >= 0 ? '+' : ''}₹{fmt2(val.pnl)}
                        </span>
                      </div>
                    ))}
                  </div>
                </Card>
              </div>
            );
          })()}

          {perf && perf.byStrategy.length > 0 && (
            <Card title="Service & Strategy Comparison Matrix" subtitle="Win %, Profit Factor, Expectancy & Net P&L by strategy">
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8125rem' }} className="tabular-nums">
                  <thead>
                    <tr style={{ borderBottom: '1px solid var(--border-subtle)', color: 'var(--text-secondary)' }}>
                      <th style={{ padding: 8, textAlign: 'left', fontWeight: 500 }}>STRATEGY</th>
                      <th style={{ padding: 8, textAlign: 'right', fontWeight: 500 }}>TRADES</th>
                      <th style={{ padding: 8, textAlign: 'right', fontWeight: 500 }}>WIN %</th>
                      <th style={{ padding: 8, textAlign: 'right', fontWeight: 500 }}>PF</th>
                      <th style={{ padding: 8, textAlign: 'right', fontWeight: 500 }}>NET P&amp;L</th>
                    </tr>
                  </thead>
                  <tbody>
                    {perf.byStrategy.map((s) => (
                      <tr key={s.key} style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                        <td style={{ padding: 8, fontWeight: 500 }}>{s.key}</td>
                        <td style={{ padding: 8, textAlign: 'right' }}>{s.trades}</td>
                        <td style={{ padding: 8, textAlign: 'right' }}>{s.winRate}%</td>
                        <td style={{ padding: 8, textAlign: 'right' }}>{s.profitFactor}</td>
                        <td style={{ padding: 8, textAlign: 'right', color: s.netPnl >= 0 ? 'var(--bullish)' : 'var(--bearish)', fontWeight: 500 }}>
                          {s.netPnl >= 0 ? '+' : ''}₹{fmt2(s.netPnl)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}

          {perf && perf.byExit.length > 0 && (
            <Card title="Breakdown by Exit Reason" subtitle="Realized performance grouped by exit trigger">
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 10 }} className="tabular-nums">
                {perf.byExit.map((g) => (
                  <div key={g.key} style={{ padding: 12, borderRadius: 8, backgroundColor: 'var(--bg-elevated)', border: '1px solid var(--border-subtle)', fontSize: '0.8125rem' }}>
                    <div style={{ fontWeight: 500 }}>{g.key}</div>
                    <div style={{ color: g.netPnl >= 0 ? 'var(--bullish)' : 'var(--bearish)', fontWeight: 500, marginTop: 4 }}>
                      {g.netPnl >= 0 ? '+' : ''}₹{fmt2(g.netPnl)}
                    </div>
                    <div style={{ color: 'var(--text-secondary)', fontSize: '0.75rem' }}>
                      {g.trades} trades · {g.winRate}% win
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 16 }}>
            <Card title="Top Winning Trades" subtitle="Highest net P&L">
              <div style={{ display: 'grid', gap: 6 }} className="tabular-nums">
                {[...filteredTrades].filter((t) => t.pnl > 0).sort((a, b) => b.pnl - a.pnl).slice(0, 5).map((t, i) => (
                  <div key={`win-${t.symbol}-${i}`} style={{ display: 'flex', justifyContent: 'space-between', padding: 8, borderRadius: 6, backgroundColor: 'var(--bg-elevated)', fontSize: '0.8125rem' }}>
                    <span style={{ fontWeight: 500 }}>{t.symbol}</span>
                    <span style={{ color: 'var(--bullish)', fontWeight: 500 }}>+₹{fmt2(t.pnl)}</span>
                  </div>
                ))}
                {filteredTrades.filter((t) => t.pnl > 0).length === 0 && (
                  <div style={{ color: 'var(--text-muted)', fontSize: '0.8125rem' }}>No winning trades in this period.</div>
                )}
              </div>
            </Card>
            <Card title="Biggest Losing Trades" subtitle="Largest drawdowns">
              <div style={{ display: 'grid', gap: 6 }} className="tabular-nums">
                {[...filteredTrades].filter((t) => t.pnl < 0).sort((a, b) => a.pnl - b.pnl).slice(0, 5).map((t, i) => (
                  <div key={`loss-${t.symbol}-${i}`} style={{ display: 'flex', justifyContent: 'space-between', padding: 8, borderRadius: 6, backgroundColor: 'var(--bg-elevated)', fontSize: '0.8125rem' }}>
                    <span style={{ fontWeight: 500 }}>{t.symbol}</span>
                    <span style={{ color: 'var(--bearish)', fontWeight: 500 }}>-₹{fmt2(Math.abs(t.pnl))}</span>
                  </div>
                ))}
                {filteredTrades.filter((t) => t.pnl < 0).length === 0 && (
                  <div style={{ color: 'var(--text-muted)', fontSize: '0.8125rem' }}>No losing trades in this period.</div>
                )}
              </div>
            </Card>
          </div>

          <Card title="Closed Trades Leaderboard" subtitle={`${filteredTrades.length} closed round-trips`}>
            {filteredTrades.length === 0 ? (
              <div style={{ color: 'var(--text-muted)', fontSize: '0.8125rem' }}>No closed trades in this period.</div>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8125rem' }} className="tabular-nums">
                  <thead>
                    <tr style={{ borderBottom: '1px solid var(--border-subtle)', color: 'var(--text-secondary)' }}>
                      <th style={{ padding: 8, textAlign: 'left', fontWeight: 500 }}>SYMBOL</th>
                      <th style={{ padding: 8, textAlign: 'right', fontWeight: 500 }}>QTY</th>
                      <th style={{ padding: 8, textAlign: 'right', fontWeight: 500 }}>ENTRY / EXIT</th>
                      <th style={{ padding: 8, textAlign: 'right', fontWeight: 500 }}>NET P&amp;L</th>
                      <th style={{ padding: 8, textAlign: 'right', fontWeight: 500 }}>EXIT REASON</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...filteredTrades].sort((a, b) => b.pnl - a.pnl).slice(0, 20).map((t, i) => (
                      <tr key={`${t.symbol}-${i}`} style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                        <td style={{ padding: 8, fontWeight: 500 }}>{t.symbol}</td>
                        <td style={{ padding: 8, textAlign: 'right' }}>{t.quantity}</td>
                        <td style={{ padding: 8, textAlign: 'right' }}>₹{fmt2(t.buyPrice)} → ₹{fmt2(t.sellPrice)}</td>
                        <td style={{ padding: 8, textAlign: 'right', color: t.pnl >= 0 ? 'var(--bullish)' : 'var(--bearish)', fontWeight: 500 }}>
                          {t.pnl >= 0 ? '+' : ''}₹{fmt2(t.pnl)}
                        </td>
                        <td style={{ padding: 8, textAlign: 'right', color: 'var(--text-secondary)' }}>{t.exitReason}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
