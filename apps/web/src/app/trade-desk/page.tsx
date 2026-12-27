'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { SetupCategory, SetupDirection, SetupItem, TradeMode } from '@atp/types';
import { colors } from '@atp/ui-tokens';
import { Card, EmptyState, ErrorState, LoadingState } from '../../components/ui/Primitives';
import { TradePlan } from '../../components/ui/Charts';
import { useLiveMarket } from '../../components/AppShell';
import { apiClient } from '../../lib/api';

const categories: Array<{ label: string; value?: SetupCategory; saved?: boolean }> = [
  { label: 'All Setups', value: undefined },
  { label: 'Stocks', value: SetupCategory.STOCKS },
  { label: 'Index Options', value: SetupCategory.INDEX_OPTIONS },
  { label: 'Stock Options', value: SetupCategory.STOCK_OPTIONS },
  { label: 'Swing', value: SetupCategory.SWING },
  { label: 'Positional', value: SetupCategory.POSITIONAL },
  { label: 'Saved', value: undefined, saved: true },
];

export default function TradeDeskPage() {
  const { overview } = useLiveMarket();
  const [setups, setSetups] = useState<SetupItem[]>([]);
  const [category, setCategory] = useState<SetupCategory | undefined>(undefined);
  const [directionFilter, setDirectionFilter] = useState<'ALL' | SetupDirection>('ALL');
  const [sortBy, setSortBy] = useState<'SCORE' | 'RR'>('SCORE');
  const [search, setSearch] = useState('');
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [showSaved, setShowSaved] = useState(false);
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
  }, [category, showSaved]);

  async function onScanLive() {
    setScanning(true);
    setError(null);
    setApplyStatus(null);
    try {
      const res = await apiClient.scanLiveSetups();
      const refreshed = await (showSaved ? apiClient.listSavedSetups() : apiClient.listSetups({ category }));
      setSetups(refreshed.data);
      setApplyStatus(
        `Scanned ${res.data.scanned} F&O stocks: published ${res.data.found} live setups (${res.data.buyCount} BUY, ${res.data.sellCount} SELL${typeof res.data.swingCount === 'number' ? `, ${res.data.swingCount} Swing` : ''}).`,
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
      setApplyStatus('Setup saved. Find it under the Saved tab.');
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

  return (
    <div style={{ display: 'grid', gap: 20 }}>
      <Card
        title="AI Trade Desk"
        subtitle="Ranked, explainable setups with rationale, invalidation, and data freshness"
      >
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12, alignItems: 'center' }}>
          {categories.map((c) => {
            const active = c.saved ? showSaved : !showSaved && category === c.value;
            return (
              <button
                key={c.label}
                onClick={() => {
                  setShowSaved(Boolean(c.saved));
                  setCategory(c.value);
                }}
                style={{
                  padding: '8px 14px',
                  borderRadius: 8,
                  border: `1px solid ${active ? colors.brandPrimary : colors.borderSubtle}`,
                  backgroundColor: active ? colors.brandPrimary : colors.bgElevated,
                  color: '#fff',
                  cursor: 'pointer',
                  fontSize: '0.875rem',
                }}
              >
                {c.label}
              </button>
            );
          })}
          <button
            type="button"
            disabled={scanning}
            onClick={() => void onScanLive()}
            style={{
              marginLeft: 'auto',
              padding: '8px 14px',
              borderRadius: 8,
              border: 'none',
              backgroundColor: colors.bullish,
              color: '#fff',
              fontWeight: 700,
              cursor: 'pointer',
              fontSize: '0.85rem',
            }}
          >
            {scanning ? 'Scanning 203 F&O stocks...' : 'Scan Live Stocks (All F&O)'}
          </button>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
          <div style={{ display: 'flex', gap: 6 }}>
            {(['ALL', SetupDirection.BUY, SetupDirection.SELL] as const).map((dir) => (
              <button
                key={dir}
                type="button"
                onClick={() => setDirectionFilter(dir)}
                style={{
                  padding: '6px 12px',
                  borderRadius: 6,
                  border: `1px solid ${directionFilter === dir ? colors.brandPrimary : colors.borderSubtle}`,
                  backgroundColor: directionFilter === dir ? 'rgba(59, 130, 246, 0.18)' : 'transparent',
                  color: directionFilter === dir ? '#60a5fa' : colors.textSecondary,
                  fontSize: '0.8rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                {dir === 'ALL' ? 'All Directions' : dir}
              </button>
            ))}
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <select
              aria-label="Sort setups"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as 'SCORE' | 'RR')}
              style={{
                padding: '7px 10px',
                borderRadius: 8,
                border: `1px solid ${colors.borderSubtle}`,
                backgroundColor: colors.bgElevated,
                color: colors.textPrimary,
                fontSize: '0.82rem',
              }}
            >
              <option value="SCORE">Sort: Highest Score</option>
              <option value="RR">Sort: Best R:R</option>
            </select>
            <input
              placeholder="Filter symbol..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              style={{
                padding: '7px 11px',
                borderRadius: 8,
                border: `1px solid ${colors.borderSubtle}`,
                backgroundColor: colors.bgElevated,
                color: colors.textPrimary,
                fontSize: '0.84rem',
                minWidth: 180,
              }}
            />
          </div>
        </div>

        {error && <ErrorState message={error} />}
        {applyStatus && (
          <div style={{ padding: 12, borderRadius: 8, backgroundColor: 'rgba(45, 212, 160, 0.14)', color: colors.bullish, marginBottom: 12 }}>
            {applyStatus}
          </div>
        )}
        {loading && <LoadingState label="Loading setups..." />}
        {!loading && filteredSetups.length === 0 && (
          <EmptyState title="No active setups" description="Check back later or switch category/direction filters." />
        )}

        {filteredSetups.length > 0 && (
          <div
            className="tabular-nums"
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))',
              gap: 10,
              marginBottom: 16,
            }}
          >
            {[
              ['Active Setups', String(filteredSetups.length), colors.textPrimary],
              ['BUY Signals', String(filteredSetups.filter((s) => s.direction === SetupDirection.BUY).length), colors.bullish],
              ['SELL Signals', String(filteredSetups.filter((s) => s.direction === SetupDirection.SELL).length), colors.bearish],
              ['Avg Score', `${Math.round(filteredSetups.reduce((a, b) => a + b.score, 0) / filteredSetups.length)}/100`, '#60a5fa'],
            ].map(([label, value, clr]) => (
              <div key={label} style={{ padding: '10px 12px', borderRadius: 8, backgroundColor: colors.bgElevated, border: `1px solid ${colors.borderSubtle}` }}>
                <div style={{ fontSize: '0.72rem', color: colors.textMuted, textTransform: 'uppercase', fontWeight: 700 }}>{label}</div>
                <div style={{ fontSize: '1.1rem', fontWeight: 800, color: clr, marginTop: 2 }}>{value}</div>
              </div>
            ))}
          </div>
        )}
        <div style={{ display: 'grid', gap: 14 }}>
          {filteredSetups.map((s) => {
            const baseSym = s.symbol.split(' ')[0].toUpperCase();
            const live = livePriceMap.get(baseSym);
            const inZone = live && live.price >= s.entryZone.min && live.price <= s.entryZone.max;
            const zoneLabel = !live
              ? null
              : inZone
                ? 'IN ENTRY ZONE'
                : s.direction === SetupDirection.BUY
                  ? live.price < s.stopLoss
                    ? 'BELOW STOP'
                    : live.price > s.entryZone.max
                      ? 'ABOVE ENTRY'
                      : 'NEAR ENTRY'
                  : live.price > s.stopLoss
                    ? 'ABOVE STOP'
                    : live.price < s.entryZone.min
                      ? 'BELOW ENTRY'
                      : 'NEAR ENTRY';
            const isStocksTab = !showSaved && category === SetupCategory.STOCKS;
            const isOptionsTab = !showSaved && (category === SetupCategory.INDEX_OPTIONS || category === SetupCategory.STOCK_OPTIONS);
            const showOptionBox = !isStocksTab && Boolean(s.legs && s.legs.length > 0);
            const expanded = Boolean(expandedIds[s.id]);
            return (
            <div
              key={s.id}
              style={{
                padding: 16,
                borderRadius: 12,
                backgroundColor: colors.bgElevated,
                border: `1px solid ${colors.borderSubtle}`,
                display: 'grid',
                gap: 10,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <strong style={{ fontSize: '1.08rem' }}>{s.symbol}</strong>
                  <span
                    style={{
                      fontSize: '0.74rem',
                      fontWeight: 700,
                      padding: '2px 8px',
                      borderRadius: 999,
                      backgroundColor: s.direction === SetupDirection.BUY ? 'rgba(45, 212, 160, 0.14)' : 'rgba(255, 92, 122, 0.14)',
                      color: s.direction === SetupDirection.BUY ? colors.bullish : colors.bearish,
                    }}
                  >
                    {s.direction} • {s.timeframe}
                  </span>
                  {live && (
                    <span className="tabular-nums" style={{ fontSize: '0.84rem', fontWeight: 700, color: colors.textPrimary }}>
                      Live ₹{live.price.toLocaleString('en-IN')}{' '}
                      <span style={{ color: live.changePercent >= 0 ? colors.bullish : colors.bearish }}>
                        ({live.changePercent >= 0 ? '+' : ''}{live.changePercent}%)
                      </span>
                    </span>
                  )}
                  {zoneLabel && (
                    <span
                      style={{
                        fontSize: '0.68rem',
                        fontWeight: 700,
                        padding: '2px 7px',
                        borderRadius: 999,
                        backgroundColor: inZone ? 'rgba(45, 212, 160, 0.18)' : 'rgba(148, 163, 184, 0.16)',
                        color: inZone ? colors.bullish : colors.textSecondary,
                      }}
                    >
                      {zoneLabel}
                    </span>
                  )}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span
                    style={{
                      fontSize: '0.76rem',
                      fontWeight: 700,
                      padding: '3px 9px',
                      borderRadius: 999,
                      backgroundColor: 'rgba(59, 130, 246, 0.18)',
                      color: '#60a5fa',
                    }}
                  >
                    Score {s.score}/100
                  </span>
                  <span style={{ fontSize: '0.72rem', color: colors.textMuted }}>{s.freshness}</span>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: showOptionBox ? 'repeat(auto-fit, minmax(280px, 1fr))' : '1fr', gap: 10 }}>
                {showOptionBox && s.legs && s.legs.length > 0 && (() => {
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
                        gap: 6,
                        padding: '11px 14px',
                        borderRadius: 8,
                        backgroundColor: 'rgba(59, 130, 246, 0.14)',
                        border: '1px solid rgba(59, 130, 246, 0.35)',
                        fontSize: '0.84rem',
                        order: isOptionsTab ? 0 : 1,
                      }}
                    >
                      <div style={{ fontSize: '0.7rem', fontWeight: 700, textTransform: 'uppercase', color: '#60a5fa' }}>
                        Option Strike (Max Profit) • Exp {leg.expiry}
                      </div>
                      <strong style={{ color: '#fff', fontSize: '0.96rem' }}>
                        BUY {leg.symbol}
                      </strong>
                      {optEntry > 0 && (
                        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', fontSize: '0.82rem' }}>
                          <span style={{ color: '#60a5fa', fontWeight: 700 }}>Price: ~₹{optEntry.toLocaleString('en-IN')}</span>
                          <span style={{ color: colors.bearish, fontWeight: 700 }}>SL: ~₹{optSl.toLocaleString('en-IN')}</span>
                          <span style={{ color: colors.bullish, fontWeight: 700 }}>
                            T: ~₹{optT1.toLocaleString('en-IN')} / ₹{optT2.toLocaleString('en-IN')} / ₹{optT3.toLocaleString('en-IN')}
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
                    gap: 6,
                    padding: '11px 14px',
                    borderRadius: 8,
                    backgroundColor: s.direction === SetupDirection.BUY ? 'rgba(45, 212, 160, 0.08)' : 'rgba(255, 92, 122, 0.08)',
                    border: `1px solid ${s.direction === SetupDirection.BUY ? 'rgba(45, 212, 160, 0.28)' : 'rgba(255, 92, 122, 0.28)'}`,
                    fontSize: '0.84rem',
                    order: isOptionsTab ? 1 : 0,
                  }}
                >
                  <div style={{ fontSize: '0.7rem', fontWeight: 700, textTransform: 'uppercase', color: colors.textSecondary }}>
                    {isStocksTab ? 'Spot / Equity Trade' : 'Spot Reference Levels'} • R:R {s.riskReward}:1
                  </div>
                  <strong style={{ color: s.direction === SetupDirection.BUY ? colors.bullish : colors.bearish, fontSize: '0.96rem' }}>
                    {s.direction} @ ₹{s.entryZone.min.toLocaleString('en-IN')} – ₹{s.entryZone.max.toLocaleString('en-IN')}
                  </strong>
                  <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', fontSize: '0.82rem' }}>
                    <span style={{ color: colors.bearish, fontWeight: 700 }}>SL: ₹{s.stopLoss.toLocaleString('en-IN')}</span>
                    <span style={{ color: colors.bullish, fontWeight: 700 }}>
                      T: {s.targets.map((t) => `₹${t.toLocaleString('en-IN')}`).join(' / ')}
                    </span>
                  </div>
                </div>
              </div>

              {expanded && (
                <div style={{ display: 'grid', gap: 10 }}>
                  <TradePlan direction={s.direction as 'BUY' | 'SELL'} stop={s.stopLoss} entryMin={s.entryZone.min} entryMax={s.entryZone.max} targets={s.targets} />

                  <div
                    style={{
                      padding: '10px 12px',
                      borderRadius: 8,
                      backgroundColor: 'rgba(15, 23, 42, 0.65)',
                      border: `1px solid ${colors.borderSubtle}`,
                      display: 'grid',
                      gap: 6,
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                      <strong style={{ fontSize: '0.82rem', color: colors.textPrimary }}>
                        Setup Logic &amp; Why This Trade ({s.strategyType})
                      </strong>
                      {s.scoreComponents && (
                        <span style={{ fontSize: '0.75rem', color: colors.textSecondary }}>
                          {Object.entries(s.scoreComponents)
                            .map(([k, v]) => `${k}: ${v}`)
                            .join(' · ')}
                        </span>
                      )}
                    </div>
                    <ul style={{ margin: '2px 0', paddingLeft: 18, fontSize: '0.84rem', color: colors.textSecondary, display: 'grid', gap: 3 }}>
                      {s.rationale.map((r, i) => (
                        <li key={i}>{r}</li>
                      ))}
                    </ul>
                    <div style={{ fontSize: '0.78rem', color: colors.warning }}>
                      Rule Invalidation: {s.invalidationCondition}
                    </div>
                  </div>
                </div>
              )}

              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                <button
                  onClick={() => {
                    setSelected(s);
                    setAcknowledged(false);
                  }}
                  style={{
                    padding: '8px 14px',
                    borderRadius: 8,
                    border: 'none',
                    backgroundColor: colors.brandPrimary,
                    color: '#fff',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  Apply Setup (Track / Paper)
                </button>
                <button
                  type="button"
                  onClick={() => setExpandedIds((prev) => ({ ...prev, [s.id]: !prev[s.id] }))}
                  style={{
                    padding: '8px 14px',
                    borderRadius: 8,
                    border: `1px solid ${colors.borderSubtle}`,
                    backgroundColor: 'transparent',
                    color: colors.textPrimary,
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  {expanded ? 'Hide Logic ▴' : 'Why This Trade ▾'}
                </button>
                <Link
                  href={`/chart/${encodeURIComponent(baseSym)}`}
                  style={{
                    padding: '8px 14px',
                    borderRadius: 8,
                    border: `1px solid ${colors.borderSubtle}`,
                    backgroundColor: 'transparent',
                    color: '#60a5fa',
                    textDecoration: 'none',
                    fontWeight: 600,
                    fontSize: '0.86rem',
                  }}
                >
                  View Chart →
                </Link>
                <button
                  onClick={() => onSave(s.id)}
                  style={{ padding: '8px 14px', borderRadius: 8, border: `1px solid ${colors.borderSubtle}`, backgroundColor: 'transparent', color: colors.textPrimary, cursor: 'pointer' }}
                >
                  Save
                </button>
                <button
                  onClick={() => onDismiss(s.id)}
                  style={{ padding: '8px 14px', borderRadius: 8, border: `1px solid ${colors.borderSubtle}`, backgroundColor: 'transparent', color: colors.textSecondary, cursor: 'pointer' }}
                >
                  Dismiss
                </button>
              </div>
            </div>
            );
          })}
        </div>
      </Card>

      {selected && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 50,
            backgroundColor: 'rgba(2, 6, 23, 0.78)',
            backdropFilter: 'blur(6px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 16,
          }}
        >
          <div style={{ width: '100%', maxWidth: 460 }}>
            <Card
              title={`Apply Setup: ${selected.symbol}`}
              subtitle="Tracking / Paper Trade only — this action never places a live broker order."
            >
              <div style={{ display: 'grid', gap: 12 }}>
                <label style={{ display: 'grid', gap: 4, fontSize: '0.875rem' }}>
                  <span>Mode</span>
                  <select
                    value={mode}
                    onChange={(e) => setMode(e.target.value as TradeMode)}
                    style={{ padding: 8, borderRadius: 6, backgroundColor: colors.bgElevated, color: colors.textPrimary, border: `1px solid ${colors.borderSubtle}` }}
                  >
                    <option value={TradeMode.PAPER}>PAPER</option>
                    <option value={TradeMode.TRACKING}>TRACKING</option>
                  </select>
                </label>
                <label style={{ display: 'grid', gap: 4, fontSize: '0.875rem' }}>
                  <span>Quantity</span>
                  <input
                    type="number"
                    min={1}
                    value={quantity}
                    onChange={(e) => setQuantity(Math.max(1, Number(e.target.value)))}
                    style={{ padding: 8, borderRadius: 6, backgroundColor: colors.bgElevated, color: colors.textPrimary, border: `1px solid ${colors.borderSubtle}` }}
                  />
                </label>
                <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: '0.85rem' }}>
                  <input type="checkbox" checked={acknowledged} onChange={(e) => setAcknowledged(e.target.checked)} />
                  <span>I acknowledge the stop-loss, risk, and that no broker order is placed.</span>
                </label>
                <div style={{ display: 'flex', gap: 10 }}>
                  <button
                    onClick={onApply}
                    style={{ padding: '8px 16px', borderRadius: 8, border: 'none', backgroundColor: colors.bullish, color: '#fff', fontWeight: 600, cursor: 'pointer' }}
                  >
                    Confirm Apply
                  </button>
                  <button
                    onClick={() => setSelected(null)}
                    style={{ padding: '8px 16px', borderRadius: 8, border: `1px solid ${colors.borderSubtle}`, backgroundColor: 'transparent', color: colors.textPrimary, cursor: 'pointer' }}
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
