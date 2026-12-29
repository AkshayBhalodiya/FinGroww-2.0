'use client';

import React, { useEffect, useState } from 'react';
import { SetupItem, SetupStatus } from '@atp/types';
import { apiClient } from '../lib/api';
import { Card, EmptyState, ErrorState, LoadingState } from './ui/Primitives';

const GROUPS = [
  { title: 'Failed', note: 'Price broke the setup', color: 'var(--bearish)', statuses: [SetupStatus.STOP_REACHED, SetupStatus.INVALIDATED] },
  { title: 'Target hit', note: 'Worked as planned', color: 'var(--bullish)', statuses: [SetupStatus.TARGET_1_REACHED] },
  { title: 'Expired', note: 'No result: time ran out or the scan dropped it', color: 'var(--text-secondary)', statuses: [SetupStatus.EXPIRED] },
];

const when = (iso?: string) =>
  iso ? new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';

export function SetupHistory() {
  const [items, setItems] = useState<SetupItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiClient
      .listSetupHistory()
      .then((res) => setItems(res.data))
      .catch((err) => setError((err as Error).message));
  }, []);

  if (error) return <ErrorState message={error} />;
  if (!items) return <Card><LoadingState label="Loading closed setups" /></Card>;
  if (items.length === 0) {
    return <EmptyState title="Nothing closed yet" description="Setups that fail, hit their target or expire in the last 7 days appear here." />;
  }

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      {GROUPS.map((group) => {
        const rows = items.filter((s) => group.statuses.includes(s.status));
        if (rows.length === 0) return null;
        return (
          <Card key={group.title} title={`${group.title} (${rows.length})`} subtitle={group.note}>
            <div style={{ display: 'grid', gap: 12 }}>
              {rows.map((s) => (
                <div key={s.id} className="tabular-nums" style={{ display: 'grid', gap: 4, padding: '12px 16px', borderRadius: 8, backgroundColor: 'var(--bg-elevated)', fontSize: '0.8125rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                    <strong style={{ fontSize: '0.9375rem', fontWeight: 500 }}>
                      {s.symbol} · {s.direction}
                    </strong>
                    <span style={{ color: 'var(--text-muted)' }}>{when(s.closedAt)}</span>
                  </div>
                  <div style={{ color: group.color }}>{s.statusReason}</div>
                  <div style={{ color: 'var(--text-secondary)' }}>
                    Entry ₹{s.entryZone.min} – ₹{s.entryZone.max} · Stop ₹{s.stopLoss} · Target ₹{s.targets[0]}
                    {s.activatedAt ? ` · Activated ${when(s.activatedAt)}` : ' · Never activated'}
                  </div>
                </div>
              ))}
            </div>
          </Card>
        );
      })}
    </div>
  );
}
