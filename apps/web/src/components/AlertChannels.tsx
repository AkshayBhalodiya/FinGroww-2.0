'use client';

import { useCallback, useEffect, useState } from 'react';
import { ChannelStatusDto } from '@atp/types';
import { Card, ErrorState } from './ui/Primitives';
import { apiClient } from '../lib/api';

const buttonStyle: React.CSSProperties = {
  height: 36,
  padding: '0 12px',
  borderRadius: 8,
  border: '1px solid var(--border-subtle)',
  backgroundColor: 'var(--bg-elevated)',
  color: 'var(--text-primary)',
};

export function AlertChannels() {
  const [status, setStatus] = useState<ChannelStatusDto | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    apiClient.getChannelStatus().then((r) => setStatus(r.data)).catch((e) => setError((e as Error).message));
  }, []);

  useEffect(() => {
    load();
    // The user links the bot in Telegram, then comes back to this tab.
    window.addEventListener('focus', load);
    return () => window.removeEventListener('focus', load);
  }, [load]);

  const run = (action: () => Promise<unknown>) => {
    setError(null);
    action().then(load).catch((e) => setError((e as Error).message));
  };

  return (
    <Card title="Alerts on your phone" subtitle="Price alerts, paper trade entries and exits, and the daily summaries.">
      {error && <ErrorState message={error} />}
      {status && (
        <div style={{ display: 'grid', gap: 12, justifyItems: 'start', fontSize: '0.875rem' }}>
          {!status.telegramAvailable ? (
            <div style={{ color: 'var(--text-secondary)' }}>Telegram alerts are not set up on this server yet.</div>
          ) : status.telegramLinked ? (
            <button type="button" style={buttonStyle} onClick={() => run(() => apiClient.unlinkTelegram())}>
              Disconnect Telegram
            </button>
          ) : (
            <button
              type="button"
              style={buttonStyle}
              onClick={() => run(async () => setLink((await apiClient.createTelegramLink()).data.url))}
            >
              Connect Telegram
            </button>
          )}
          {link && !status.telegramLinked && (
            <a href={link} target="_blank" rel="noreferrer">
              Open Telegram and press Start (link works for 15 minutes)
            </a>
          )}
          <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <input
              type="checkbox"
              checked={status.morningBriefing}
              onChange={(e) => run(() => apiClient.setMorningBriefing(e.target.checked))}
            />
            Morning summary at 9:00 and paper trading report at 3:45 PM IST on trading days
          </label>
          <div style={{ color: 'var(--text-secondary)' }}>Phone devices registered for push: {status.pushDevices}</div>
        </div>
      )}
    </Card>
  );
}
