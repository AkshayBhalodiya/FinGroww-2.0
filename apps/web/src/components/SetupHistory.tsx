'use client';

import React, { useEffect, useState } from 'react';
import { ReportCardRow, SetupItem, setupRecord } from '@atp/types';
import { apiClient } from '../lib/api';
import { Card, EmptyState, ErrorState, LoadingState } from './ui/Primitives';

const GROUPS = [
  { key: 'running', title: 'Running', note: 'Activated; waiting for the stop or the target', color: 'var(--text-primary)' },
  { key: 'failed', title: 'Failed', note: 'Price broke the setup', color: 'var(--bearish)' },
  { key: 'targetHit', title: 'Target hit', note: 'Worked as planned', color: 'var(--bullish)' },
  { key: 'expired', title: 'Expired', note: 'No result: time ran out or the scan dropped it', color: 'var(--text-secondary)' },
] as const;

const when = (iso?: string) =>
  iso ? new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';

export function SetupHistory() {
  const [items, setItems] = useState<SetupItem[] | null>(null);
  const [months, setMonths] = useState<ReportCardRow[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiClient
      .listSetupHistory()
      .then((res) => setItems(res.data))
      .catch((err) => setError((err as Error).message));
    // The monthly table is extra: the page works without it.
    apiClient
      .getSetupReportCard()
      .then((res) => setMonths(res.data))
      .catch(() => undefined);
  }, []);

  if (error) return <ErrorState message={error} />;
  if (!items) return <Card><LoadingState label="Loading closed setups" /></Card>;
  if (items.length === 0) {
    return <EmptyState title="Nothing here yet" description="Activated setups, and those that fail, hit their target or expire in the last 30 days, appear here." />;
  }

  const record = setupRecord(items);

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <Card title="Track record" subtitle="Activated setups from the last 30 days that reached the target or the stop">
        <div style={{ fontSize: '0.9375rem' }}>
          {record.successPercent === null
            ? 'Nothing has reached a target or a stop yet.'
            : `${record.targetHit.length} of ${record.decided} reached the target (${record.successPercent}%). Charges are not counted, so this is not profit.`}
        </div>
      </Card>
      {months.length > 0 && (
        <Card title="Strategy report card" subtitle="Last six months: setups that reached the target or the stop. Charges are not counted.">
          <div style={{ overflowX: 'auto' }}>
            <table className="tabular-nums" style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8125rem', textAlign: 'left' }}>
              <thead>
                <tr>
                  {['Month', 'Strategy', 'Target', 'Stop', 'Success'].map((label) => (
                    <th key={label} style={{ padding: '6px 8px', fontWeight: 500, color: 'var(--text-muted)' }}>{label}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {months.map((m) => (
                  <tr key={`${m.month}-${m.strategy}`} style={{ borderTop: '1px solid var(--border-subtle)' }}>
                    <td style={{ padding: '6px 8px', whiteSpace: 'nowrap' }}>{m.month}</td>
                    <td style={{ padding: '6px 8px' }}>{m.strategy}</td>
                    <td style={{ padding: '6px 8px' }}>{m.targetHit}</td>
                    <td style={{ padding: '6px 8px' }}>{m.stopped}</td>
                    <td style={{ padding: '6px 8px' }}>{m.successPercent}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
      {GROUPS.map((group) => {
        const rows = record[group.key];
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
                    <span style={{ color: 'var(--text-muted)' }}>{when(s.closedAt ?? s.activatedAt)}</span>
                  </div>
                  <div style={{ color: group.color }}>{s.statusReason ?? 'Price entered the entry zone'}</div>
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
