'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AuthSessionSummary } from '@atp/types';
import { Card, ErrorState, LoadingState } from '../../components/ui/Primitives';
import { apiClient } from '../../lib/api';
import { colors } from '@atp/ui-tokens';
import { AlertChannels } from '../../components/AlertChannels';
import { PushToggle } from '../../components/PushToggle';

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
  const [sessions, setSessions] = useState<AuthSessionSummary[]>([]);
  const [loginHistory, setLoginHistory] = useState<Array<{ id: string; outcome: string; ipAddress?: string; userAgent?: string; createdAt: string }>>([]);
  const [mfaEnrol, setMfaEnrol] = useState<{ secret: string; otpauthUri: string } | null>(null);
  const [mfaCode, setMfaCode] = useState('');
  const [mfaPassword, setMfaPassword] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);

  const load = useCallback(() => {
    apiClient
      .getConsents()
      .then((res) => setConsents(res.data))
      .catch((err) => setError((err as Error).message));
    apiClient
      .sessions()
      .then((res) => setSessions(res.data))
      .catch(() => undefined);
    apiClient
      .loginHistory()
      .then((res) => setLoginHistory(res.data))
      .catch(() => undefined);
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

      <Card title="Security & MFA" subtitle="Protect your account with TOTP two-factor authentication or sign out everywhere.">
        <div style={{ display: 'grid', gap: 14 }}>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <button
              onClick={() => run(async () => {
                const res = await apiClient.enrolMfa();
                setMfaEnrol(res.data);
                setRecoveryCodes(null);
                return 'Authenticator secret generated. Scan or enter it, then confirm with a 6-digit code.';
              })}
              style={{ padding: '8px 14px', borderRadius: 8, border: 'none', backgroundColor: colors.brandPrimary, color: '#fff', cursor: 'pointer' }}
            >
              Setup 2FA (TOTP)
            </button>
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
          </div>

          {mfaEnrol && (
            <div style={{ display: 'grid', gap: 8, padding: 12, borderRadius: 8, backgroundColor: colors.bgElevated, border: `1px solid ${colors.borderSubtle}` }}>
              <div style={{ fontSize: '0.85rem', color: colors.textSecondary }}>
                Manual key: <code style={{ color: colors.textPrimary }}>{mfaEnrol.secret}</code>
              </div>
              <div style={{ fontSize: '0.78rem', color: colors.textMuted, wordBreak: 'break-all' }}>
                {mfaEnrol.otpauthUri}
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <input
                  placeholder="6-digit code"
                  value={mfaCode}
                  onChange={(e) => setMfaCode(e.target.value)}
                  style={{ padding: 8, borderRadius: 6, backgroundColor: colors.bgPrimary, color: colors.textPrimary, border: `1px solid ${colors.borderSubtle}` }}
                />
                <button
                  disabled={!mfaCode.trim()}
                  onClick={() => run(async () => {
                    const res = await apiClient.confirmMfa(mfaCode.trim());
                    setRecoveryCodes(res.data.recoveryCodes);
                    setMfaEnrol(null);
                    setMfaCode('');
                    return '2FA enabled. Save your recovery codes now.';
                  })}
                  style={{ padding: '8px 14px', borderRadius: 8, border: 'none', backgroundColor: colors.bullish, color: '#fff', cursor: 'pointer' }}
                >
                  Confirm & Enable 2FA
                </button>
              </div>
            </div>
          )}

          {recoveryCodes && (
            <div style={{ padding: 12, borderRadius: 8, backgroundColor: colors.bgElevated, border: `1px solid ${colors.borderSubtle}` }}>
              <strong style={{ fontSize: '0.86rem' }}>Recovery codes (shown once):</strong>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 6 }}>
                {recoveryCodes.map((c) => <code key={c} style={{ padding: '3px 8px', borderRadius: 4, backgroundColor: colors.bgPrimary }}>{c}</code>)}
              </div>
            </div>
          )}

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <input
              type="password"
              placeholder="Password (to disable 2FA)"
              value={mfaPassword}
              onChange={(e) => setMfaPassword(e.target.value)}
              style={{ padding: 8, borderRadius: 6, backgroundColor: colors.bgElevated, color: colors.textPrimary, border: `1px solid ${colors.borderSubtle}` }}
            />
            <input
              placeholder="6-digit TOTP code"
              value={mfaCode}
              onChange={(e) => setMfaCode(e.target.value)}
              style={{ padding: 8, borderRadius: 6, backgroundColor: colors.bgElevated, color: colors.textPrimary, border: `1px solid ${colors.borderSubtle}` }}
            />
            <button
              disabled={!mfaPassword || !mfaCode.trim()}
              onClick={() => run(async () => {
                await apiClient.disableMfa(mfaPassword, mfaCode.trim());
                setMfaPassword('');
                setMfaCode('');
                return '2FA disabled.';
              })}
              style={{ padding: '8px 14px', borderRadius: 8, border: `1px solid ${colors.borderSubtle}`, backgroundColor: 'transparent', color: colors.textPrimary, cursor: 'pointer' }}
            >
              Disable 2FA
            </button>
          </div>
        </div>
      </Card>

      <Card title="Active sessions" subtitle="Revoke an individual device session if you no longer recognize it.">
        {sessions.length === 0 ? (
          <div style={{ color: colors.textSecondary, fontSize: '0.86rem' }}>No active sessions found.</div>
        ) : (
          <div style={{ display: 'grid', gap: 8 }}>
            {sessions.map((s) => (
              <div key={s.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', padding: '10px 12px', borderRadius: 8, backgroundColor: colors.bgElevated }}>
                <div style={{ fontSize: '0.84rem' }}>
                  <strong>{s.ipAddress ?? 'Unknown IP'}</strong> · {s.userAgent ?? 'Unknown device'}
                  <div style={{ color: colors.textMuted, fontSize: '0.76rem' }}>Created {new Date(s.createdAt).toLocaleString()}</div>
                </div>
                <button
                  onClick={() => run(async () => {
                    await apiClient.revokeSession(s.id);
                    setSessions((prev) => prev.filter((item) => item.id !== s.id));
                    return 'Session revoked.';
                  })}
                  style={{ padding: '6px 12px', borderRadius: 6, border: `1px solid ${colors.bearish}`, backgroundColor: 'transparent', color: colors.bearish, cursor: 'pointer' }}
                >
                  Revoke
                </button>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Card title="Login history" subtitle="Recent sign-in attempts on your account.">
        {loginHistory.length === 0 ? (
          <div style={{ color: colors.textSecondary, fontSize: '0.86rem' }}>No sign-in attempts recorded yet.</div>
        ) : (
          <div style={{ display: 'grid', gap: 6 }}>
            {loginHistory.slice(0, 15).map((ev) => (
              <div key={ev.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', padding: '8px 10px', borderRadius: 6, backgroundColor: colors.bgElevated, fontSize: '0.82rem' }}>
                <strong style={{ color: ev.outcome === 'SUCCESS' ? colors.bullish : colors.bearish }}>{ev.outcome}</strong>
                <span>{ev.ipAddress ?? 'Unknown IP'} · {new Date(ev.createdAt).toLocaleString()}</span>
              </div>
            ))}
          </div>
        )}
      </Card>

      <AlertChannels />
      <PushToggle />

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
      <div style={{ fontSize: '0.8125rem', display: 'flex', gap: 16 }}>
        <a href="/terms">Terms of use</a>
        <a href="/privacy">Privacy notice</a>
      </div>
    </div>
  );
}
