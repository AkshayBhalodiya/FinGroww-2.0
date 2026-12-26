'use client';

import { useEffect, useState } from 'react';
import { TradeItem, TradeStatus } from '@atp/types';
import { colors } from '@atp/ui-tokens';
import { Card, EmptyState, ErrorState, LoadingState } from '../../components/ui/Primitives';
import { BarList, SplitBar } from '../../components/ui/Charts';
import { apiClient } from '../../lib/api';

export default function MyTradesPage() {
  const [trades, setTrades] = useState<TradeItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  function load() {
    setLoading(true);
    apiClient
      .listTrades()
      .then((res) => setTrades(res.data))
      .catch((err) => setError((err as Error).message))
      .finally(() => setLoading(false));
  }

  useEffect(() => {
    load();
  }, []);

  async function onClose(trade: TradeItem) {
    const raw = window.prompt(`Enter exit price for ${trade.symbol}:`, String(trade.plannedEntry));
    if (!raw) return;
    const exitPrice = Number(raw);
    if (!Number.isFinite(exitPrice) || exitPrice <= 0) return;
    try {
      await apiClient.closeTrade(trade.id, { exitPrice, exitReason: 'Manual close' });
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <Card title="My Trade Desk" subtitle="Tracked & paper trades (no live broker execution)">
      {error && <ErrorState message={error} />}
      {loading && <LoadingState label="Loading your trades..." />}
      {!loading && trades.length === 0 && (
        <EmptyState title="No trades yet" description="Sign in and apply a setup from AI Trade Desk." />
      )}
      {trades.length > 0 && (
        <div style={{ display: 'grid', gap: 22, margin: '6px 0 18px' }}>
          <div>
            <div style={{ fontSize: '0.82rem', fontWeight: 700, color: colors.textSecondary, marginBottom: 10 }}>Trades by status</div>
            <SplitBar parts={[
              { label: 'Active', value: trades.filter((t) => t.status === 'ACTIVE').length, color: colors.info },
              { label: 'Pending', value: trades.filter((t) => t.status === 'PENDING').length, color: colors.warning },
              { label: 'Closed', value: trades.filter((t) => t.status === 'CLOSED').length, color: colors.textMuted },
            ]} />
          </div>
          {trades.some((t) => t.realizedPnl !== undefined) && (
            <div>
              <div style={{ fontSize: '0.82rem', fontWeight: 700, color: colors.textSecondary, marginBottom: 10 }}>Realised P&amp;L per trade</div>
              <BarList diverging format={(v) => (v >= 0 ? '+' : '−') + '₹' + Math.abs(Math.round(v)).toLocaleString('en-IN')} rows={trades.filter((t) => t.realizedPnl !== undefined).map((t) => ({ label: t.symbol, value: t.realizedPnl as number, sub: t.direction }))} />
            </div>
          )}
        </div>
      )}
      <div style={{ display: 'grid', gap: 12 }}>
        {trades.map((t) => (
          <div
            key={t.id}
            style={{
              padding: 14,
              borderRadius: 10,
              backgroundColor: colors.bgElevated,
              border: `1px solid ${colors.borderSubtle}`,
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: 10,
            }}
          >
            <div>
              <strong>{t.symbol}</strong> ({t.direction} • {t.mode} • {t.status})
              <div style={{ fontSize: '0.85rem', color: colors.textSecondary, marginTop: 4 }}>
                Entry: {t.plannedEntry} | Stop: {t.stopLoss} | Qty: {t.quantity}
                {t.realizedPnl !== undefined && ` | Realized P&L: ${t.realizedPnl}`}
              </div>
            </div>
            {t.status === TradeStatus.ACTIVE && (
              <button
                onClick={() => onClose(t)}
                style={{
                  padding: '6px 12px',
                  borderRadius: 6,
                  border: 'none',
                  backgroundColor: colors.brandPrimary,
                  color: '#fff',
                  cursor: 'pointer',
                }}
              >
                Close Trade
              </button>
            )}
          </div>
        ))}
      </div>
    </Card>
  );
}
