'use client';

import { useEffect, useState } from 'react';
import { BriefingDto } from '@atp/types';
import { Card } from './ui/Primitives';
import { apiClient } from '../lib/api';

/** Hidden when signed out or when the summary cannot be loaded. */
export function MorningBriefing() {
  const [data, setData] = useState<BriefingDto | null>(null);
  useEffect(() => {
    let current = true;
    apiClient.getBriefing().then((r) => current && setData(r.data)).catch(() => undefined);
    return () => {
      current = false;
    };
  }, []);
  if (!data) return null;
  const fmtInr = (n: number) => n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  return (
    <Card title="Today's summary" subtitle={`${data.date} · ${data.mood} · ${data.moodReason}`}>
      <div style={{ display: 'grid', gap: 16, fontSize: '0.875rem' }} className="tabular-nums">
        <div style={{ display: 'grid', gap: 8 }}>
          <div style={{ fontSize: '0.75rem', fontWeight: 500, color: 'var(--text-secondary)' }}>Top setups</div>
          {data.setups.length === 0 ? (
            <div style={{ color: 'var(--text-muted)' }}>No live scanner setups yet</div>
          ) : (
            data.setups.map((s) => (
              <div
                key={`${s.symbol}-${s.direction}`}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 12,
                  padding: '8px 12px',
                  borderRadius: 8,
                  backgroundColor: 'var(--bg-elevated)',
                  flexWrap: 'wrap',
                }}
              >
                <span style={{ fontWeight: 500 }}>
                  {s.symbol} · {s.direction} · {s.score}/100
                </span>
                <span style={{ color: 'var(--text-secondary)', fontSize: '0.8125rem' }}>
                  Entry ₹{fmtInr(s.entryMin)}–₹{fmtInr(s.entryMax)} · SL ₹{fmtInr(s.stopLoss)}
                </span>
              </div>
            ))
          )}
        </div>
        <div style={{ display: 'grid', gap: 8 }}>
          <div style={{ fontSize: '0.75rem', fontWeight: 500, color: 'var(--text-secondary)' }}>Open paper positions</div>
          {data.positions.length === 0 ? (
            <div style={{ color: 'var(--text-muted)' }}>None</div>
          ) : (
            data.positions.map((p, i) => (
              <div
                key={`${p.symbol}-${i}`}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 12,
                  padding: '8px 12px',
                  borderRadius: 8,
                  backgroundColor: 'var(--bg-elevated)',
                }}
              >
                <span style={{ fontWeight: 500 }}>{p.symbol}</span>
                <span style={{ color: 'var(--text-secondary)', fontSize: '0.8125rem' }}>
                  Qty {p.quantity} @ ₹{fmtInr(p.averagePrice)}
                </span>
              </div>
            ))
          )}
        </div>
        <div style={{ color: 'var(--text-secondary)', fontSize: '0.8125rem' }}>
          Active price alerts: {data.activeAlerts}
        </div>
      </div>
    </Card>
  );
}
