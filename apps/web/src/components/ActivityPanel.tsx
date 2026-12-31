'use client';

import React, { useEffect, useState } from 'react';
import { ActivityItemDto } from '@atp/types';
import { apiClient } from '../lib/api';

const FILTERS: Array<[string, string]> = [
  ['ALL', 'All'],
  ['RADAR', 'AI Radar'],
  ['TIPS', 'Tips'],
  ['ORDERS', 'Orders & SL'],
];

/** The header's running log, refreshed while it is open. */
export function ActivityPanel({ onClose }: { onClose: () => void }) {
  const [items, setItems] = useState<ActivityItemDto[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [filter, setFilter] = useState('ALL');

  useEffect(() => {
    const load = () =>
      apiClient
        .listActivity()
        .then((res) => {
          setItems(res.data);
          setFailed(false);
        })
        .catch(() => setFailed(true));
    void load();
    const timer = setInterval(() => void load(), 30_000);
    return () => clearInterval(timer);
  }, []);

  const shown = (items ?? []).filter((i) => filter === 'ALL' || i.group === filter);
  const note = (text: string) => <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{text}</div>;

  return (
    <div className="header-panel tabular-nums" role="dialog" aria-label="Activity log">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ fontWeight: 500, fontSize: '0.875rem' }}>Activity log</span>
        <button type="button" onClick={onClose} style={{ background: 'none', border: 'none', color: 'var(--text-muted)', fontSize: '0.75rem' }}>
          Close
        </button>
      </div>
      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
        {FILTERS.map(([key, label]) => (
          <button
            key={key}
            type="button"
            aria-pressed={filter === key}
            onClick={() => setFilter(key)}
            style={{
              fontSize: '0.72rem',
              padding: '4px 8px',
              borderRadius: 6,
              border: '1px solid var(--border-subtle)',
              backgroundColor: filter === key ? 'var(--bg-elevated)' : 'transparent',
              color: filter === key ? 'var(--text-primary)' : 'var(--text-muted)',
            }}
          >
            {label}
          </button>
        ))}
      </div>
      {failed && note('Could not load activity. Sign in, or try again shortly.')}
      {!failed && items === null && note('Loading…')}
      {!failed && items !== null && shown.length === 0 && note('Nothing here yet.')}
      {shown.map((i, index) => (
        <div key={`${i.at}-${index}`} style={{ padding: 8, borderRadius: 8, backgroundColor: 'var(--bg-elevated)', fontSize: '0.75rem', display: 'grid', gap: 2 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
            <strong style={{ fontWeight: 500 }}>{i.title}</strong>
            <span style={{ color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>
              {new Date(i.at).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}
            </span>
          </div>
          <span style={{ color: 'var(--text-secondary)' }}>{i.detail}</span>
        </div>
      ))}
    </div>
  );
}
