'use client';

import { useEffect, useState } from 'react';
import { SetupCategory, SetupDirection, SetupItem, TradeMode } from '@atp/types';
import { colors } from '@atp/ui-tokens';
import { Card, EmptyState, ErrorState, LoadingState } from '../../components/ui/Primitives';
import { BarList, TradePlan } from '../../components/ui/Charts';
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
  const [setups, setSetups] = useState<SetupItem[]>([]);
  const [category, setCategory] = useState<SetupCategory | undefined>(undefined);
  const [showSaved, setShowSaved] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<SetupItem | null>(null);
  const [quantity, setQuantity] = useState(10);
  const [mode, setMode] = useState<TradeMode>(TradeMode.PAPER);
  const [acknowledged, setAcknowledged] = useState(false);
  const [applyStatus, setApplyStatus] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    setError(null);
    (showSaved ? apiClient.listSavedSetups() : apiClient.listSetups({ category }))
      .then((res) => setSetups(res.data))
      .catch((err) => setError((err as Error).message))
      .finally(() => setLoading(false));
  }, [category, showSaved]);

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
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 16 }}>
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
        </div>

        {error && <ErrorState message={error} />}
        {applyStatus && (
          <div style={{ padding: 12, borderRadius: 8, backgroundColor: 'rgba(45, 212, 160, 0.14)', color: colors.bullish, marginBottom: 12 }}>
            {applyStatus}
          </div>
        )}
        {loading && <LoadingState label="Loading setups..." />}
        {!loading && setups.length === 0 && (
          <EmptyState title="No active setups" description="Check back later or switch category filters." />
        )}

        {setups.length > 1 && (
          <div style={{ marginBottom: 18 }}>
            <div style={{ fontSize: '0.82rem', fontWeight: 700, color: colors.textSecondary, marginBottom: 10 }}>Setup score ranking</div>
            <BarList format={(v) => v + '/100'} rows={[...setups].sort((a, b) => b.score - a.score).map((s) => ({ label: s.symbol, value: s.score, sub: s.direction + ' · R:R ' + s.riskReward }))} />
          </div>
        )}
        <div style={{ display: 'grid', gap: 14 }}>
          {setups.map((s) => (
            <div
              key={s.id}
              style={{
                padding: 16,
                borderRadius: 10,
                backgroundColor: colors.bgElevated,
                border: `1px solid ${colors.borderSubtle}`,
                display: 'grid',
                gap: 10,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                <div>
                  <strong style={{ fontSize: '1.05rem' }}>{s.symbol}</strong>{' '}
                  <span
                    style={{
                      fontSize: '0.75rem',
                      padding: '2px 8px',
                      borderRadius: 999,
                      backgroundColor: s.direction === SetupDirection.BUY ? 'rgba(45, 212, 160, 0.14)' : 'rgba(255, 92, 122, 0.14)',
                      color: s.direction === SetupDirection.BUY ? colors.bullish : colors.bearish,
                    }}
                  >
                    {s.direction} • {s.timeframe}
                  </span>
                </div>
                <div style={{ fontSize: '0.75rem', color: colors.textSecondary }}>
                  Score: {s.score}/100 • {s.freshness} • {s.source}
                </div>
              </div>

              <div style={{ fontSize: '0.875rem', color: colors.textSecondary }}>{s.strategyType}</div>

              <div style={{ display: 'flex', gap: 20, flexWrap: 'wrap', fontSize: '0.875rem' }}>
                <span>Entry: {s.entryZone.min} – {s.entryZone.max}</span>
                <span style={{ color: colors.bearish }}>Stop: {s.stopLoss}</span>
                <span style={{ color: colors.bullish }}>Targets: {s.targets.join(' / ')}</span>
                <span>R:R {s.riskReward}:1</span>
              </div>

              <TradePlan direction={s.direction as 'BUY' | 'SELL'} stop={s.stopLoss} entryMin={s.entryZone.min} entryMax={s.entryZone.max} targets={s.targets} />

              <ul style={{ margin: '4px 0', paddingLeft: 18, fontSize: '0.85rem', color: colors.textSecondary }}>
                {s.rationale.map((r, i) => (
                  <li key={i}>{r}</li>
                ))}
              </ul>

              <div style={{ fontSize: '0.8rem', color: colors.warning }}>
                Invalidation: {s.invalidationCondition}
              </div>

              <div>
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
                </button>{' '}
                <button
                  onClick={() => onSave(s.id)}
                  style={{ padding: '8px 14px', borderRadius: 8, border: `1px solid ${colors.borderSubtle}`, backgroundColor: 'transparent', color: colors.textPrimary, cursor: 'pointer' }}
                >
                  Save
                </button>{' '}
                <button
                  onClick={() => onDismiss(s.id)}
                  style={{ padding: '8px 14px', borderRadius: 8, border: `1px solid ${colors.borderSubtle}`, backgroundColor: 'transparent', color: colors.textSecondary, cursor: 'pointer' }}
                >
                  Dismiss
                </button>
              </div>
            </div>
          ))}
        </div>
      </Card>

      {selected && (
        <Card
          title={`Apply Setup: ${selected.symbol}`}
          subtitle="Tracking / Paper Trade only — this action never places a live broker order."
        >
          <div style={{ display: 'grid', gap: 12, maxWidth: 420 }}>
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
      )}
    </div>
  );
}
