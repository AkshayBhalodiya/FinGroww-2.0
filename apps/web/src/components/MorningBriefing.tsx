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
  return (
    <Card title="Today's summary" subtitle={`${data.date} · ${data.mood} · ${data.moodReason}`}>
      <div style={{ display: 'grid', gap: 12, fontSize: '0.875rem' }} className="tabular-nums">
        <div>
          <strong>Top setups</strong>
          {data.setups.length === 0 ? (
            <div style={{ color: 'var(--text-secondary)' }}>No live scanner setups yet.</div>
          ) : (
            data.setups.map((s) => (
              <div key={`${s.symbol}-${s.direction}`}>
                {s.symbol} {s.direction} {s.score}/100 · entry {s.entryMin}–{s.entryMax} · SL {s.stopLoss}
              </div>
            ))
          )}
        </div>
        <div>
          <strong>Open paper positions</strong>
          {data.positions.length === 0 ? (
            <div style={{ color: 'var(--text-secondary)' }}>None.</div>
          ) : (
            data.positions.map((p, i) => (
              <div key={`${p.symbol}-${i}`}>
                {p.symbol} · qty {p.quantity} @ ₹{p.averagePrice}
              </div>
            ))
          )}
        </div>
        <div style={{ color: 'var(--text-secondary)' }}>Active price alerts: {data.activeAlerts}</div>
      </div>
    </Card>
  );
}
