'use client';

import { useEffect, useState } from 'react';
import { LiveSafetySettingsDto } from '@atp/types';
import { Card, ErrorState } from './ui/Primitives';
import { apiClient } from '../lib/api';

const button = { height: 36, padding: '0 14px', borderRadius: 8, border: '1px solid var(--border-subtle)', backgroundColor: 'var(--bg-elevated)', color: 'var(--text-primary)', fontSize: '0.8125rem' } as const;
const field = { height: 34, padding: '0 10px', borderRadius: 6, border: '1px solid var(--border-subtle)', backgroundColor: 'var(--bg-elevated)', color: 'var(--text-primary)', width: '100%', minWidth: 0 } as const;
const muted = { color: 'var(--text-muted)', fontSize: '0.8125rem' } as const;

const LIMITS: Array<[keyof Omit<LiveSafetySettingsDto, 'killSwitch' | 'killReason'>, string, string]> = [
  ['maxOrderValue', 'Max value of one order (₹)', 'Larger orders are refused.'],
  ['maxOrdersPerDay', 'Max live orders per day', 'Counts orders placed since midnight IST.'],
  ['dailyLossLimit', 'Daily loss limit (₹)', "No new orders once today's P&L in Upstox is down this much. Checked only while Upstox is connected."],
];

/** The kill switch and the order limits, as two cards. Used on Live trading and in Settings. */
export function LiveControls({ onChange }: { onChange?: () => void }) {
  const [limits, setLimits] = useState<LiveSafetySettingsDto | null>(null);
  const [killed, setKilled] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiClient.getLiveStatus().then(
      (r) => {
        setLimits(r.data.settings);
        setKilled(r.data.settings.killSwitch);
        setReason(r.data.settings.killReason ?? '');
      },
      (err) => setError((err as Error).message),
    );
  }, []);

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    setNote(null);
    try {
      await action();
      onChange?.();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (!limits) return error ? <ErrorState message={error} /> : null;

  return (
    <>
      <Card title="Kill switch" subtitle="Refuses every new live order until you turn it off">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <span style={{ fontSize: '0.875rem', fontWeight: 500, color: killed ? 'var(--bearish)' : 'var(--text-secondary)' }}>{killed ? `On: live orders are stopped${reason ? ` · ${reason}` : ''}` : 'Off'}</span>
          {!killed && (
            <input aria-label="Reason for stopping" placeholder="Reason (optional)" maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} style={{ ...field, flex: '1 1 200px', width: 'auto' }} />
          )}
          <button
            type="button"
            disabled={busy}
            style={{ ...button, color: killed ? 'var(--text-primary)' : 'var(--bearish)' }}
            onClick={() => void run(async () => {
              const { settings } = (await apiClient.updateLiveSafety(killed ? { killSwitch: false } : { killSwitch: true, killReason: reason })).data;
              setKilled(settings.killSwitch);
              setReason(settings.killReason ?? '');
            })}
          >
            {killed ? 'Turn kill switch off' : 'Stop all live trading'}
          </button>
        </div>
      </Card>

      <Card title="Your limits">
        <form
          style={{ display: 'grid', gap: 12, fontSize: '0.8125rem' }}
          onSubmit={(e) => {
            e.preventDefault();
            const { maxOrderValue, maxOrdersPerDay, dailyLossLimit } = limits;
            void run(async () => {
              await apiClient.updateLiveSafety({ maxOrderValue, maxOrdersPerDay, dailyLossLimit });
              setNote('Limits saved.');
            });
          }}
        >
          {LIMITS.map(([key, label, help]) => (
            <label key={key} style={{ display: 'grid', gap: 4 }}>
              {label}
              <input type="number" required min={1} step={1} value={limits[key] || ''} onChange={(e) => setLimits({ ...limits, [key]: Number(e.target.value) })} style={field} />
              <span style={{ ...muted, fontSize: '0.75rem' }}>{help}</span>
            </label>
          ))}
          <button type="submit" disabled={busy} style={{ ...button, justifySelf: 'start' }}>Save limits</button>
          {error && <div role="alert" style={{ color: 'var(--bearish)' }}>{error}</div>}
          {note && <div style={{ color: 'var(--text-secondary)' }}>{note}</div>}
        </form>
      </Card>
    </>
  );
}
