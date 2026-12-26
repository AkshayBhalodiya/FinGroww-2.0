'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Card, ErrorState, LoadingState } from '../../components/ui/Primitives';
import { apiClient } from '../../lib/api';
import { colors } from '@atp/ui-tokens';

type Consents = Record<string, { granted: boolean; version: string; at: string }>;

const CONSENT_LABELS: Array<{ key: string; label: string; hint: string }> = [
  { key: 'terms', label: 'Terms of use', hint: 'Required to use the workspace.' },
  { key: 'privacy', label: 'Privacy notice', hint: 'How your data is stored and used.' },
  { key: 'marketData', label: 'Market-data terms', hint: 'Delayed/live data is for personal use only.' },
  { key: 'notifications', label: 'Notifications', hint: 'Alerts and reminders you configure.' },
  { key: 'brokerConnection', label: 'Broker connection', hint: 'Needed before any broker is linked.' },
];

function download(filename: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export default function AccountPage() {
  const router = useRouter();
  const [consents, setConsents] = useState<Consents | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [password, setPassword] = useState('');

  const load = useCallback(() => {
    apiClient
      .getConsents()
      .then((res) => setConsents(res.data))
      .catch((err) => setError((err as Error).message));
  }, []);

  useEffect(load, [load]);

  async function run(action: () => Promise<string | void>) {
    setError(null);
    setInfo(null);
    try {
      const msg = await action();
      if (msg) setInfo(msg);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <div style={{ display: 'grid', gap: 20 }}>
      {error && <ErrorState message={error} />}
      {info && <div style={{ padding: 12, borderRadius: 8, backgroundColor: 'rgba(45, 212, 160, 0.14)', color: colors.bullish }}>{info}</div>}

      <Card title="Consents" subtitle="Each change is recorded with a version and timestamp. You can withdraw at any time.">
        {!consents && <LoadingState label="Loading consents..." />}
        {consents &&
          CONSENT_LABELS.map((c) => {
            const state = consents[c.key];
            return (
              <label key={c.key} style={{ display: 'flex', gap: 10, alignItems: 'flex-start', padding: '8px 0', borderBottom: `1px solid ${colors.borderSubtle}` }}>
                <input
                  type="checkbox"
                  checked={Boolean(state?.granted)}
                  onChange={(e) => run(async () => { setConsents((await apiClient.setConsent(c.key, e.target.checked)).data); })}
                />
                <span>
                  <strong>{c.label}</strong>
                  <div style={{ color: colors.textSecondary, fontSize: '0.8rem' }}>
                    {c.hint} {state ? `Last updated ${new Date(state.at).toLocaleString()} (v${state.version})` : 'Not yet recorded.'}
                  </div>
                </span>
              </label>
            );
          })}
      </Card>

      <Card title="Your data" subtitle="Download a copy of what we hold about you.">
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <button
            onClick={() => run(async () => {
              const res = await apiClient.exportMyData();
              download(`my-data-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(res.data, null, 2), 'application/json');
              return 'Data export downloaded.';
            })}
            style={{ padding: '8px 14px', borderRadius: 8, border: 'none', backgroundColor: colors.brandPrimary, color: '#fff', cursor: 'pointer' }}
          >
            Download my data (JSON)
          </button>
          <button
            onClick={() => run(async () => {
              const res = await apiClient.exportJournalCsv();
              download(res.data.filename, res.data.content, res.data.contentType);
              return 'Journal CSV downloaded.';
            })}
            style={{ padding: '8px 14px', borderRadius: 8, border: `1px solid ${colors.borderSubtle}`, backgroundColor: 'transparent', color: colors.textPrimary, cursor: 'pointer' }}
          >
            Export journal (CSV)
          </button>
        </div>
      </Card>

      <Card title="Security" subtitle="Sign out everywhere if you lost a device or suspect someone else has access.">
        <button
          onClick={() => run(async () => {
            const res = await apiClient.logoutAll();
            window.localStorage.removeItem('atp_access_token');
            window.localStorage.removeItem('atp_refresh_token');
            router.push('/login');
            return `Signed out of ${res.data.revokedSessions} session(s).`;
          })}
          style={{ padding: '8px 14px', borderRadius: 8, border: `1px solid ${colors.borderSubtle}`, backgroundColor: 'transparent', color: colors.textPrimary, cursor: 'pointer' }}
        >
          Sign out of all devices
        </button>
      </Card>

      <Card title="Delete account" subtitle="Confirm with your password. Staff process the request after checking retention rules; you can cancel until then.">
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <input
            type="password"
            placeholder="Password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            style={{ padding: 8, borderRadius: 6, backgroundColor: colors.bgElevated, color: colors.textPrimary, border: `1px solid ${colors.borderSubtle}` }}
          />
          <button
            disabled={!password}
            onClick={() => run(async () => {
              const res = await apiClient.requestAccountDeletion(password);
              setPassword('');
              return `Deletion requested at ${new Date(res.data.deletionRequestedAt).toLocaleString()}.`;
            })}
            style={{ padding: '8px 14px', borderRadius: 8, border: 'none', backgroundColor: colors.bearish, color: '#fff', cursor: 'pointer' }}
          >
            Request deletion
          </button>
          <button
            onClick={() => run(async () => { await apiClient.cancelAccountDeletion(); return 'Deletion request cancelled.'; })}
            style={{ padding: '8px 14px', borderRadius: 8, border: `1px solid ${colors.borderSubtle}`, backgroundColor: 'transparent', color: colors.textPrimary, cursor: 'pointer' }}
          >
            Cancel request
          </button>
        </div>
      </Card>
    </div>
  );
}
