'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  ArrowUpRight,
  BarChart3,
  Bookmark,
  ChevronDown,
  ChevronUp,
  Radar,
  Search,
  X,
} from 'lucide-react';
import { SetupCategory, SetupDirection, SetupItem, SetupPerformanceReportDto, SetupStatus, TradeMode } from '@atp/types';
import { Card, EmptyState, ErrorState, LoadingState } from '../../components/ui/Primitives';
import { TradePlan } from '../../components/ui/Charts';
import { SetupHistory } from '../../components/SetupHistory';
import { useLiveMarket } from '../../components/AppShell';
import { apiClient } from '../../lib/api';

const categories: Array<{ label: string; value?: SetupCategory; saved?: boolean; performance?: boolean; history?: boolean }> = [
  { label: 'All setups', value: undefined },
  { label: 'Stocks', value: SetupCategory.STOCKS },
  { label: 'Index options', value: SetupCategory.INDEX_OPTIONS },
  { label: 'Stock options', value: SetupCategory.STOCK_OPTIONS },
  { label: 'Swing', value: SetupCategory.SWING },
  { label: 'Positional', value: SetupCategory.POSITIONAL },
  { label: 'Saved', value: undefined, saved: true },
  { label: 'Running & closed', value: undefined, history: true },
  { label: 'Results & accuracy', value: undefined, performance: true },
];

const zoneCopy: Record<string, string> = {
  IN_ENTRY: 'In entry zone',
  BELOW_STOP: 'Below stop',
  ABOVE_STOP: 'Above stop',
  ABOVE_ENTRY: 'Above entry',
  BELOW_ENTRY: 'Below entry',
  NEAR_ENTRY: 'Near entry',
};

export default function TradeDeskPage() {
  const { overview } = useLiveMarket();
  const [setups, setSetups] = useState<SetupItem[]>([]);
  const [category, setCategory] = useState<SetupCategory | undefined>(undefined);
  const [directionFilter, setDirectionFilter] = useState<'ALL' | SetupDirection>('ALL');
  const [sortBy, setSortBy] = useState<'SCORE' | 'RR'>('SCORE');
  const [search, setSearch] = useState('');
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [showSaved, setShowSaved] = useState(false);
  const [showPerformance, setShowPerformance] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [perfReport, setPerfReport] = useState<SetupPerformanceReportDto | null>(null);
  const [perfLoading, setPerfLoading] = useState(false);
  const [loading, setLoading] = useState(true);
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<SetupItem | null>(null);
  const [quantity, setQuantity] = useState(10);
  const [mode, setMode] = useState<TradeMode>(TradeMode.PAPER);
  const [acknowledged, setAcknowledged] = useState(false);
  const [applyStatus, setApplyStatus] = useState<string | null>(null);
  const autoScannedRef = useRef(false);

  const livePriceMap = useMemo(() => {
    const map = new Map<string, { price: number; changePercent: number }>();
    for (const idx of overview?.indices ?? []) {
      map.set(idx.symbol.toUpperCase(), { price: idx.lastPrice, changePercent: idx.changePercent });
    }
    for (const st of overview?.stocks ?? []) {
      map.set(st.symbol.toUpperCase(), { price: st.lastPrice, changePercent: st.changePercent });
    }
    return map;
  }, [overview]);

  const filteredSetups = useMemo(() => {
    const q = search.trim().toUpperCase();
    return setups
      .filter((s) => {
        if (directionFilter !== 'ALL' && s.direction !== directionFilter) return false;
        if (q && !s.symbol.toUpperCase().includes(q)) return false;
        return true;
      })
      .sort((a, b) => (sortBy === 'RR' ? b.riskReward - a.riskReward : b.score - a.score));
  }, [setups, directionFilter, search, sortBy]);

  useEffect(() => {
    if (showPerformance) {
      setPerfLoading(true);
      setError(null);
      apiClient
        .getSetupPerformance()
        .then((res) => setPerfReport(res.data))
        .catch((err) => setError((err as Error).message))
        .finally(() => setPerfLoading(false));
      return;
    }
    setLoading(true);
    setError(null);
    (showSaved ? apiClient.listSavedSetups() : apiClient.listSetups({ category }))
      .then((res) => {
        setSetups(res.data);
        if (!showSaved && !category && !autoScannedRef.current && !res.data.some((s) => s.source === 'LIVE_STRATEGY_SCANNER')) {
          autoScannedRef.current = true;
          void onScanLive();
        }
      })
      .catch((err) => setError((err as Error).message))
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [category, showSaved, showPerformance]);

  async function onScanLive() {
    setScanning(true);
    setError(null);
    setApplyStatus(null);
    try {
      const res = await apiClient.scanLiveSetups();
      const refreshed = await (showSaved ? apiClient.listSavedSetups() : apiClient.listSetups({ category }));
      setSetups(refreshed.data);
      setApplyStatus(
        `AI tested ${res.data.scanned} F&O stocks` +
          (typeof res.data.candidatesFound === 'number'
            ? ` (${res.data.candidatesFound} candidates, filtered ${res.data.rejectedLowProb ?? 0} unconfirmed/low-prob)`
            : '') +
          `: published ${res.data.found} confirmed setups (${res.data.buyCount} Buy, ${res.data.sellCount} Sell${typeof res.data.swingCount === 'number' ? `, ${res.data.swingCount} Swing` : ''}).`,
      );
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setScanning(false);
    }
  }

  async function onSave(id: string) {
    setError(null);
    try {
      await apiClient.saveSetup(id);
      setApplyStatus('Setup saved under the Saved tab.');
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function onDismiss(id: string) {
    setError(null);
    try {
      await apiClient.dismissSetup(id);
      setSetups((prev) => prev.filter((x) => x.id !== id));
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function onApply() {
    if (!selected) return;
    setApplyStatus(null);
    setError(null);
    try {
      const res = await apiClient.applySetup(selected.id, {
        mode,
        quantity,
        userAcknowledgedRisk: acknowledged,
        idempotencyKey: `${selected.id}-${Date.now()}`,
      });
      setApplyStatus(
        `Added to My Trade Desk (Trade ID: ${res.data.tradeId}, Mode: ${res.data.mode}, Broker order placed: ${String(res.data.brokerOrderPlaced)}).`,
      );
      setSelected(null);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  const buyCount = filteredSetups.filter((s) => s.direction === SetupDirection.BUY).length;
  const sellCount = filteredSetups.filter((s) => s.direction === SetupDirection.SELL).length;
  const avgScore = filteredSetups.length
    ? Math.round(filteredSetups.reduce((a, b) => a + b.score, 0) / filteredSetups.length)
    : 0;

  return (
    <div style={{ display: 'grid', gap: 24 }}>
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 16,
        }}
      >
        <div>
          <h1 style={{ margin: 0, fontSize: '1.75rem', fontWeight: 500, lineHeight: 1.15, color: 'var(--text-primary)' }}>
            AI Trade Desk
          </h1>
          <div style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)', marginTop: 4 }}>
            Ranked setups with entry zone, stop-loss, targets, and rule invalidation
          </div>
        </div>

        <button
          type="button"
          disabled={scanning}
          onClick={() => void onScanLive()}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 8,
            height: 36,
            padding: '0 16px',
            borderRadius: 8,
            border: 'none',
            backgroundColor: '#ededed',
            color: '#141415',
            fontWeight: 500,
            fontSize: '0.875rem',
          }}
        >
          <Radar size={16} strokeWidth={1.5} />
          {scanning ? 'Scanning F&O stocks...' : 'Scan live F&O stocks'}
        </button>
      </div>

      <div
        style={{
          display: 'grid',
          gap: 12,
          padding: 16,
          borderRadius: 12,
          backgroundColor: 'var(--bg-surface)',
          border: '1px solid var(--border-subtle)',
        }}
      >
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          {categories.map((c) => {
            const list = !showPerformance && !showHistory;
            const active = c.performance
              ? showPerformance
              : c.history
                ? showHistory
                : c.saved
                  ? list && showSaved
                  : list && !showSaved && category === c.value;
            return (
              <button
                key={c.label}
                type="button"
                onClick={() => {
                  setShowPerformance(Boolean(c.performance));
                  setShowHistory(Boolean(c.history));
                  setShowSaved(Boolean(c.saved));
                  setCategory(c.value);
                }}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  height: 32,
                  padding: '0 12px',
                  borderRadius: 8,
                  border: `1px solid ${active ? 'var(--border-strong)' : 'var(--border-subtle)'}`,
                  backgroundColor: active ? 'var(--bg-elevated)' : 'transparent',
                  boxShadow: active ? 'inset 0 1px 0 rgba(255, 255, 255, 0.08)' : 'none',
                  color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                  fontSize: '0.8125rem',
                  fontWeight: active ? 500 : 400,
                }}
              >
                {c.performance && <BarChart3 size={14} strokeWidth={1.5} />}
                {c.label}
              </button>
            );
          })}
        </div>

        <div
          style={{
            display: 'flex',
            gap: 12,
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            paddingTop: 12,
            borderTop: '1px solid var(--border-subtle)',
          }}
        >
          <div style={{ display: 'flex', gap: 8 }}>
            {(['ALL', SetupDirection.BUY, SetupDirection.SELL] as const).map((dir) => {
              const active = directionFilter === dir;
              return (
                <button
                  key={dir}
                  type="button"
                  onClick={() => setDirectionFilter(dir)}
                  style={{
                    height: 32,
                    padding: '0 12px',
                    borderRadius: 6,
                    border: `1px solid ${active ? 'var(--border-strong)' : 'var(--border-subtle)'}`,
                    backgroundColor: active ? 'var(--bg-elevated)' : 'transparent',
                    color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                    fontSize: '0.75rem',
                    fontWeight: 500,
                  }}
                >
                  {dir === 'ALL' ? 'All directions' : dir === SetupDirection.BUY ? 'Buy' : 'Sell'}
                </button>
              );
            })}
          </div>

          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <select
              aria-label="Sort setups"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as 'SCORE' | 'RR')}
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
              <option value="SCORE">Sort: Highest score</option>
              <option value="RR">Sort: Best R:R</option>
            </select>

            <div style={{ position: 'relative' }}>
              <Search
                size={14}
                strokeWidth={1.5}
                color="var(--text-muted)"
                style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)' }}
              />
              <input
                placeholder="Filter symbol"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                style={{
                  height: 32,
                  padding: '0 12px 0 32px',
                  borderRadius: 8,
                  border: '1px solid var(--border-subtle)',
                  backgroundColor: 'var(--bg-elevated)',
                  color: 'var(--text-primary)',
                  fontSize: '0.8125rem',
                  width: 180,
                }}
              />
            </div>
          </div>
        </div>
      </div>

      {showHistory ? (
        <SetupHistory />
      ) : showPerformance ? (
        <div style={{ display: 'grid', gap: 16 }}>
          {perfLoading && (
            <Card>
              <LoadingState label="Evaluating intraday 15m bars and setup accuracy..." />
            </Card>
          )}
          {!perfLoading && perfReport && (
            <>
              <div
                className="tabular-nums"
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))',
                  gap: 12,
                }}
              >
                {[
                  [
                    `Intraday (${perfReport.intradayBacktest.timeframe}) win rate`,
                    `${perfReport.intradayBacktest.winRatePercent}%`,
                    perfReport.intradayBacktest.winRatePercent >= 50 ? 'var(--bullish)' : 'var(--bearish)',
                  ],
                  [
                    'Intraday wins / losses',
                    `${perfReport.intradayBacktest.wins}W / ${perfReport.intradayBacktest.losses}L (${perfReport.intradayBacktest.open} open)`,
                    'var(--text-primary)',
                  ],
                  [
                    'Published setups win rate',
                    perfReport.overall.resolvedSignals > 0 ? `${perfReport.overall.winRatePercent}%` : `${perfReport.overall.totalSignals} active`,
                    perfReport.overall.winRatePercent >= 50 ? 'var(--bullish)' : 'var(--text-primary)',
                  ],
                  [
                    'Intraday avg return',
                    `${perfReport.intradayBacktest.avgReturnPercent >= 0 ? '+' : ''}${perfReport.intradayBacktest.avgReturnPercent}%`,
                    perfReport.intradayBacktest.avgReturnPercent >= 0 ? 'var(--bullish)' : 'var(--bearish)',
                  ],
                ].map(([label, value, clr]) => (
                  <div
                    key={label}
                    style={{
                      padding: '12px 16px',
                      borderRadius: 12,
                      backgroundColor: 'var(--bg-surface)',
                      border: '1px solid var(--border-subtle)',
                      display: 'grid',
                      gap: 4,
                    }}
                  >
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>{label}</div>
                    <div style={{ fontSize: '1.375rem', fontWeight: 500, lineHeight: 1.15, color: clr }}>{value}</div>
                  </div>
                ))}
              </div>

              <Card
                title="Accuracy breakdown"
                subtitle={`Evaluated on real ${perfReport.intradayBacktest.timeframe} bars (${perfReport.intradayBacktest.symbolsTested} F&O stocks, ${perfReport.intradayBacktest.lookbackDays}d) + published setups`}
              >
                <div style={{ display: 'grid', gap: 12 }} className="tabular-nums">
                  {[
                    {
                      label: `Intraday ${perfReport.intradayBacktest.timeframe} strategy`,
                      wins: perfReport.intradayBacktest.wins,
                      losses: perfReport.intradayBacktest.losses,
                      pending: perfReport.intradayBacktest.open,
                      winRatePercent: perfReport.intradayBacktest.winRatePercent,
                      avgReturnPercent: perfReport.intradayBacktest.avgReturnPercent,
                    },
                    ...perfReport.byCategory,
                  ].map((b) => (
                    <div key={b.label} style={{ display: 'grid', gap: 6 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8125rem' }}>
                        <span style={{ color: 'var(--text-primary)', fontWeight: 500 }}>{b.label}</span>
                        <span style={{ color: 'var(--text-secondary)' }}>
                          {b.wins}W · {b.losses}L · {b.pending} open ·{' '}
                          <span style={{ color: b.winRatePercent >= 50 ? 'var(--bullish)' : 'var(--text-primary)', fontWeight: 500 }}>
                            {b.winRatePercent}% win rate
                          </span>{' '}
                          ({b.avgReturnPercent >= 0 ? '+' : ''}{b.avgReturnPercent}% avg)
                        </span>
                      </div>
                      <div style={{ height: 6, borderRadius: 4, backgroundColor: 'var(--bg-elevated)', overflow: 'hidden' }}>
                        <div
                          style={{
                            width: `${Math.min(100, Math.max(2, b.winRatePercent))}%`,
                            height: '100%',
                            backgroundColor: b.winRatePercent >= 50 ? 'var(--bullish)' : 'var(--bearish)',
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </Card>

              <Card
                title={`Intraday (${perfReport.intradayBacktest.timeframe}) verified trades`}
                subtitle="Signals generated by portal strategy on real 15m OHLCV bars and checked against SL / Target 1"
              >
                {perfReport.intradayBacktest.recentTrades.length === 0 ? (
                  <EmptyState title="No intraday signals triggered" description="Not enough 15m bars loaded yet for the selected symbols." />
                ) : (
                  <div style={{ overflowX: 'auto' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8125rem' }} className="tabular-nums">
                      <thead>
                        <tr style={{ borderBottom: '1px solid var(--border-subtle)', color: 'var(--text-muted)', textAlign: 'left' }}>
                          <th style={{ padding: '8px 12px', fontWeight: 500 }}>Symbol</th>
                          <th style={{ padding: '8px 12px', fontWeight: 500 }}>Side</th>
                          <th style={{ padding: '8px 12px', fontWeight: 500 }}>Entry</th>
                          <th style={{ padding: '8px 12px', fontWeight: 500 }}>SL</th>
                          <th style={{ padding: '8px 12px', fontWeight: 500 }}>Target 1</th>
                          <th style={{ padding: '8px 12px', fontWeight: 500 }}>Exit</th>
                          <th style={{ padding: '8px 12px', fontWeight: 500 }}>Result</th>
                          <th style={{ padding: '8px 12px', fontWeight: 500 }}>Return</th>
                          <th style={{ padding: '8px 12px', fontWeight: 500 }}>Graph</th>
                        </tr>
                      </thead>
                      <tbody>
                        {perfReport.intradayBacktest.recentTrades.map((t, i) => (
                          <tr key={`${t.symbol}-${t.entryTime}-${i}`} style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                            <td style={{ padding: '8px 12px', fontWeight: 500, color: 'var(--text-primary)' }}>{t.symbol}</td>
                            <td style={{ padding: '8px 12px', color: t.direction === SetupDirection.BUY ? 'var(--bullish)' : 'var(--bearish)' }}>{t.direction}</td>
                            <td style={{ padding: '8px 12px' }}>₹{t.entryPrice.toLocaleString('en-IN')}</td>
                            <td style={{ padding: '8px 12px', color: 'var(--bearish)' }}>₹{t.stopLoss.toLocaleString('en-IN')}</td>
                            <td style={{ padding: '8px 12px', color: 'var(--bullish)' }}>₹{t.target1.toLocaleString('en-IN')}</td>
                            <td style={{ padding: '8px 12px' }}>₹{t.exitPrice.toLocaleString('en-IN')}</td>
                            <td style={{ padding: '8px 12px', color: t.outcome === 'TARGET_HIT' ? 'var(--bullish)' : t.outcome === 'STOP_HIT' ? 'var(--bearish)' : 'var(--text-secondary)' }}>
                              {t.outcome === 'TARGET_HIT' ? 'Target hit' : t.outcome === 'STOP_HIT' ? 'Stop hit' : 'Open'}
                            </td>
                            <td style={{ padding: '8px 12px', color: t.returnPercent >= 0 ? 'var(--bullish)' : 'var(--bearish)' }}>
                              {t.returnPercent >= 0 ? '+' : ''}{t.returnPercent}%
                            </td>
                            <td style={{ padding: '8px 12px' }}>
                              <Link href={`/chart/${encodeURIComponent(t.symbol)}`} style={{ color: 'var(--text-secondary)', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                                Chart <ArrowUpRight size={14} strokeWidth={1.5} />
                              </Link>
                            </td>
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
      ) : (
        <>
      {filteredSetups.length > 0 && (
        <div
          className="tabular-nums"
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))',
            gap: 12,
          }}
        >
          {[
            ['Active setups', String(filteredSetups.length), 'var(--text-primary)'],
            ['Buy signals', String(buyCount), 'var(--bullish)'],
            ['Sell signals', String(sellCount), 'var(--bearish)'],
            ['Average score', `${avgScore}/100`, 'var(--text-primary)'],
          ].map(([label, value, clr]) => (
            <div
              key={label}
              style={{
                padding: '12px 16px',
                borderRadius: 12,
                backgroundColor: 'var(--bg-surface)',
                border: '1px solid var(--border-subtle)',
                display: 'grid',
                gap: 4,
              }}
            >
              <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', fontWeight: 400 }}>{label}</div>
              <div style={{ fontSize: '1.5rem', fontWeight: 500, lineHeight: 1.15, color: clr }}>{value}</div>
            </div>
          ))}
        </div>
      )}

      {error && <ErrorState message={error} />}
      {applyStatus && (
        <div
          style={{
            padding: '12px 16px',
            borderRadius: 8,
            backgroundColor: 'var(--bg-surface)',
            border: '1px solid var(--border-subtle)',
            color: 'var(--bullish)',
            fontSize: '0.875rem',
          }}
        >
          {applyStatus}
        </div>
      )}
      {loading && (
        <Card>
          <LoadingState label="Loading setups" />
        </Card>
      )}
      {!loading && filteredSetups.length === 0 && (
        <EmptyState title="No active setups" description="Switch category or direction filters, or run a live F&O scan." />
      )}

      <div style={{ display: 'grid', gap: 16 }}>
        {filteredSetups.map((s) => {
          const baseSym = s.symbol.split(' ')[0].toUpperCase();
          const live = livePriceMap.get(baseSym);
          const inZone = live && live.price >= s.entryZone.min && live.price <= s.entryZone.max;
          const zoneKey = !live
            ? null
            : inZone
              ? 'IN_ENTRY'
              : s.direction === SetupDirection.BUY
                ? live.price < s.stopLoss
                  ? 'BELOW_STOP'
                  : live.price > s.entryZone.max
                    ? 'ABOVE_ENTRY'
                    : 'NEAR_ENTRY'
                : live.price > s.stopLoss
                  ? 'ABOVE_STOP'
                  : live.price < s.entryZone.min
                    ? 'BELOW_ENTRY'
                    : 'NEAR_ENTRY';
          const isStocksTab = !showSaved && category === SetupCategory.STOCKS;
          const isOptionsTab = !showSaved && (category === SetupCategory.INDEX_OPTIONS || category === SetupCategory.STOCK_OPTIONS);
          const showOptionBox = !isStocksTab && Boolean(s.legs && s.legs.length > 0);
          const expanded = Boolean(expandedIds[s.id]);
          const isBuy = s.direction === SetupDirection.BUY;

          return (
            <div
              key={s.id}
              style={{
                padding: 20,
                borderRadius: 12,
                backgroundColor: 'var(--bg-surface)',
                border: '1px solid var(--border-subtle)',
                display: 'grid',
                gap: 16,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                  <span style={{ fontSize: '1.125rem', fontWeight: 500, color: 'var(--text-primary)' }}>{s.symbol}</span>
                  <span
                    style={{
                      fontSize: '0.75rem',
                      fontWeight: 500,
                      padding: '2px 8px',
                      borderRadius: 4,
                      backgroundColor: isBuy ? 'rgba(76, 195, 138, 0.12)' : 'rgba(229, 72, 77, 0.12)',
                      color: isBuy ? 'var(--bullish)' : 'var(--bearish)',
                    }}
                  >
                    {s.direction} · {s.timeframe}
                  </span>
                  {live && (
                    <span className="tabular-nums" style={{ fontSize: '0.875rem', fontWeight: 500, color: 'var(--text-primary)' }}>
                      ₹{live.price.toLocaleString('en-IN')}{' '}
                      <span style={{ color: live.changePercent >= 0 ? 'var(--bullish)' : 'var(--bearish)', fontSize: '0.8125rem' }}>
                        ({live.changePercent >= 0 ? '+' : ''}
                        {live.changePercent}%)
                      </span>
                    </span>
                  )}
                  {s.status === SetupStatus.TRIGGERED && (
                    <span style={{ fontSize: '0.75rem', padding: '2px 8px', borderRadius: 4, backgroundColor: 'rgba(76, 195, 138, 0.12)', color: 'var(--bullish)' }}>
                      Activated{s.activatedAt ? ` ${new Date(s.activatedAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}` : ''}
                    </span>
                  )}
                  {zoneKey && (
                    <span
                      style={{
                        fontSize: '0.75rem',
                        fontWeight: 400,
                        padding: '2px 8px',
                        borderRadius: 4,
                        backgroundColor: 'var(--bg-elevated)',
                        border: '1px solid var(--border-subtle)',
                        color: inZone ? 'var(--bullish)' : 'var(--text-secondary)',
                      }}
                    >
                      {zoneCopy[zoneKey]}
                    </span>
                  )}
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }} className="tabular-nums">
                  <span
                    style={{
                      fontSize: '0.75rem',
                      fontWeight: 500,
                      padding: '2px 8px',
                      borderRadius: 4,
                      backgroundColor: 'var(--bg-elevated)',
                      border: '1px solid var(--border-subtle)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    Score {s.score}/100
                  </span>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                    {s.freshness === 'DELAYED' ? 'Delayed' : s.freshness}
                  </span>
                </div>
              </div>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: showOptionBox ? 'repeat(auto-fit, minmax(280px, 1fr))' : '1fr',
                  gap: 12,
                }}
              >
                {showOptionBox &&
                  s.legs &&
                  s.legs.length > 0 &&
                  (() => {
                    const leg = s.legs[0];
                    const optEntry = leg.indicativePremium ?? 0;
                    const spotMid = (s.entryZone.min + s.entryZone.max) / 2;
                    const spotRisk = Math.max(0.5, Math.abs(spotMid - s.stopLoss));
                    const optSl = optEntry > 0 ? Math.max(1, Math.round((optEntry - 0.55 * spotRisk) * 100) / 100) : 0;
                    const optT1 = optEntry > 0 ? Math.round((optEntry + 0.55 * 1.5 * spotRisk) * 100) / 100 : 0;
                    const optT2 = optEntry > 0 ? Math.round((optEntry + 0.65 * 2.2 * spotRisk) * 100) / 100 : 0;
                    const optT3 = optEntry > 0 ? Math.round((optEntry + 0.75 * 3.0 * spotRisk) * 100) / 100 : 0;
                    return (
                      <div
                        className="tabular-nums"
                        style={{
                          display: 'grid',
                          gap: 8,
                          padding: '12px 16px',
                          borderRadius: 8,
                          backgroundColor: 'var(--bg-elevated)',
                          border: '1px solid var(--border-subtle)',
                          fontSize: '0.8125rem',
                          order: isOptionsTab ? 0 : 1,
                        }}
                      >
                        <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                          Option strike (max profit) · Exp {leg.expiry}
                        </div>
                        <div style={{ color: 'var(--text-primary)', fontSize: '0.9375rem', fontWeight: 500 }}>
                          BUY {leg.symbol}
                        </div>
                        {optEntry > 0 && (
                          <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', fontSize: '0.8125rem' }}>
                            <span style={{ color: 'var(--text-primary)', fontWeight: 500 }}>
                              Entry ~₹{optEntry.toLocaleString('en-IN')}
                            </span>
                            <span style={{ color: 'var(--bearish)', fontWeight: 500 }}>
                              SL ~₹{optSl.toLocaleString('en-IN')}
                            </span>
                            <span style={{ color: 'var(--bullish)', fontWeight: 500 }}>
                              T ~₹{optT1.toLocaleString('en-IN')} / ₹{optT2.toLocaleString('en-IN')} / ₹{optT3.toLocaleString('en-IN')}
                            </span>
                          </div>
                        )}
                      </div>
                    );
                  })()}

                <div
                  className="tabular-nums"
                  style={{
                    display: 'grid',
                    gap: 8,
                    padding: '12px 16px',
                    borderRadius: 8,
                    backgroundColor: 'var(--bg-elevated)',
                    border: '1px solid var(--border-subtle)',
                    fontSize: '0.8125rem',
                    order: isOptionsTab ? 1 : 0,
                  }}
                >
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                    {isStocksTab ? 'Spot equity trade' : 'Spot reference levels'} · R:R {s.riskReward}:1
                  </div>
                  <div style={{ color: isBuy ? 'var(--bullish)' : 'var(--bearish)', fontSize: '0.9375rem', fontWeight: 500 }}>
                    {s.direction} @ ₹{s.entryZone.min.toLocaleString('en-IN')} – ₹{s.entryZone.max.toLocaleString('en-IN')}
                  </div>
                  <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', fontSize: '0.8125rem' }}>
                    <span style={{ color: 'var(--bearish)', fontWeight: 500 }}>SL ₹{s.stopLoss.toLocaleString('en-IN')}</span>
                    <span style={{ color: 'var(--bullish)', fontWeight: 500 }}>
                      T {s.targets.map((t) => `₹${t.toLocaleString('en-IN')}`).join(' / ')}
                    </span>
                  </div>
                </div>
              </div>

              {expanded && (
                <div style={{ display: 'grid', gap: 12 }}>
                  <TradePlan
                    direction={s.direction as 'BUY' | 'SELL'}
                    stop={s.stopLoss}
                    entryMin={s.entryZone.min}
                    entryMax={s.entryZone.max}
                    targets={s.targets}
                  />

                  <div
                    style={{
                      padding: '12px 16px',
                      borderRadius: 8,
                      backgroundColor: 'var(--bg-elevated)',
                      border: '1px solid var(--border-subtle)',
                      display: 'grid',
                      gap: 8,
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                      <span style={{ fontSize: '0.8125rem', fontWeight: 500, color: 'var(--text-primary)' }}>
                        Setup logic ({s.strategyType})
                      </span>
                      {s.scoreComponents && (
                        <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }} className="tabular-nums">
                          {Object.entries(s.scoreComponents)
                            .map(([k, v]) => `${k}: ${v}`)
                            .join(' · ')}
                        </span>
                      )}
                    </div>
                    <ul style={{ margin: 0, paddingLeft: 16, fontSize: '0.8125rem', color: 'var(--text-secondary)', display: 'grid', gap: 4 }}>
                      {s.rationale.map((r, i) => (
                        <li key={i}>{r}</li>
                      ))}
                    </ul>
                    <div style={{ fontSize: '0.75rem', color: 'var(--warning)' }}>
                      Rule invalidation: {s.invalidationCondition}
                    </div>
                  </div>
                </div>
              )}

              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                <button
                  type="button"
                  onClick={() => {
                    setSelected(s);
                    setAcknowledged(false);
                  }}
                  style={{
                    height: 32,
                    padding: '0 12px',
                    borderRadius: 8,
                    border: 'none',
                    backgroundColor: '#ededed',
                    color: '#141415',
                    fontWeight: 500,
                    fontSize: '0.8125rem',
                  }}
                >
                  Apply setup
                </button>
                <button
                  type="button"
                  onClick={() => setExpandedIds((prev) => ({ ...prev, [s.id]: !prev[s.id] }))}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                    height: 32,
                    padding: '0 12px',
                    borderRadius: 8,
                    border: '1px solid var(--border-subtle)',
                    backgroundColor: 'var(--bg-elevated)',
                    color: 'var(--text-primary)',
                    fontWeight: 400,
                    fontSize: '0.8125rem',
                  }}
                >
                  {expanded ? 'Hide logic' : 'Why this trade'}
                  {expanded ? <ChevronUp size={14} strokeWidth={1.5} /> : <ChevronDown size={14} strokeWidth={1.5} />}
                </button>
                <Link
                  href={`/chart/${encodeURIComponent(baseSym)}`}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                    height: 32,
                    padding: '0 12px',
                    borderRadius: 8,
                    border: '1px solid var(--border-subtle)',
                    backgroundColor: 'transparent',
                    color: 'var(--text-secondary)',
                    textDecoration: 'none',
                    fontWeight: 400,
                    fontSize: '0.8125rem',
                  }}
                >
                  View on graph
                  <ArrowUpRight size={14} strokeWidth={1.5} />
                </Link>

                <div style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
                  <button
                    type="button"
                    onClick={() => onSave(s.id)}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                      height: 32,
                      padding: '0 12px',
                      borderRadius: 8,
                      border: '1px solid var(--border-subtle)',
                      backgroundColor: 'transparent',
                      color: 'var(--text-secondary)',
                      fontSize: '0.8125rem',
                    }}
                  >
                    <Bookmark size={14} strokeWidth={1.5} />
                    Save
                  </button>
                  <button
                    type="button"
                    onClick={() => onDismiss(s.id)}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                      height: 32,
                      padding: '0 12px',
                      borderRadius: 8,
                      border: '1px solid var(--border-subtle)',
                      backgroundColor: 'transparent',
                      color: 'var(--text-muted)',
                      fontSize: '0.8125rem',
                    }}
                  >
                    <X size={14} strokeWidth={1.5} />
                    Dismiss
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>
        </>
      )}

      {selected && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 50,
            backgroundColor: 'rgba(0, 0, 0, 0.72)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 16,
          }}
        >
          <div style={{ width: '100%', maxWidth: 460 }}>
            <Card
              title={`Apply setup: ${selected.symbol}`}
              subtitle="Tracking / Paper Trade only — never places a live broker order"
            >
              <div style={{ display: 'grid', gap: 12 }}>
                <label style={{ display: 'grid', gap: 4, fontSize: '0.8125rem', color: 'var(--text-secondary)' }}>
                  <span>Mode</span>
                  <select
                    value={mode}
                    onChange={(e) => setMode(e.target.value as TradeMode)}
                    style={{
                      height: 36,
                      padding: '0 12px',
                      borderRadius: 8,
                      backgroundColor: 'var(--bg-elevated)',
                      color: 'var(--text-primary)',
                      border: '1px solid var(--border-subtle)',
                    }}
                  >
                    <option value={TradeMode.PAPER}>PAPER</option>
                    <option value={TradeMode.TRACKING}>TRACKING</option>
                  </select>
                </label>
                <label style={{ display: 'grid', gap: 4, fontSize: '0.8125rem', color: 'var(--text-secondary)' }}>
                  <span>Quantity</span>
                  <input
                    type="number"
                    min={1}
                    value={quantity}
                    onChange={(e) => setQuantity(Math.max(1, Number(e.target.value)))}
                    style={{
                      height: 36,
                      padding: '0 12px',
                      borderRadius: 8,
                      backgroundColor: 'var(--bg-elevated)',
                      color: 'var(--text-primary)',
                      border: '1px solid var(--border-subtle)',
                    }}
                  />
                </label>
                <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: '0.8125rem', color: 'var(--text-primary)' }}>
                  <input type="checkbox" checked={acknowledged} onChange={(e) => setAcknowledged(e.target.checked)} />
                  <span>I acknowledge the stop-loss, risk, and that no broker order is placed.</span>
                </label>
                <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
                  <button
                    type="button"
                    onClick={onApply}
                    style={{
                      height: 36,
                      padding: '0 16px',
                      borderRadius: 8,
                      border: 'none',
                      backgroundColor: '#ededed',
                      color: '#141415',
                      fontWeight: 500,
                      fontSize: '0.875rem',
                    }}
                  >
                    Confirm apply
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelected(null)}
                    style={{
                      height: 36,
                      padding: '0 16px',
                      borderRadius: 8,
                      border: '1px solid var(--border-subtle)',
                      backgroundColor: 'transparent',
                      color: 'var(--text-secondary)',
                      fontSize: '0.875rem',
                    }}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
