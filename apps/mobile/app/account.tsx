import { useCallback, useState } from 'react';
import { useFocusEffect, useRouter } from 'expo-router';
import { AuthSessionSummary } from '@atp/types';
import { colors } from '@atp/ui-tokens';
import { clearTokens, mobileApiClient } from '../src/lib/secure-api';
import { shareTextFile } from '../src/lib/share';
import { MobileErrorBanner } from '../src/components/MobilePrimitives';
import { Button, Card, Field, ListRow, Muted, Notice, Row2, Screen, SignInGate, Strong, Toggle, dateTime, useAction, useSession } from '../src/components/ui';
import { AlertChannels } from '../src/components/AlertChannels';

type Consents = Record<string, { granted: boolean; version: string; at: string }>;
type LoginEvent = { id: string; outcome: string; ipAddress?: string; createdAt: string };

const ITEMS: Array<{ key: string; label: string; hint: string }> = [
  { key: 'terms', label: 'Terms of use', hint: 'Required to use the app.' },
  { key: 'privacy', label: 'Privacy notice', hint: 'How your data is stored and used.' },
  { key: 'marketData', label: 'Market-data terms', hint: 'Data is for personal use only.' },
  { key: 'notifications', label: 'Notifications', hint: 'Alerts and reminders you configure.' },
  { key: 'brokerConnection', label: 'Broker connection', hint: 'Needed before any broker is linked.' },
];

export default function AccountScreen() {
  const router = useRouter();
  const signedIn = useSession();
  const { busy, error, message, run, setError } = useAction();
  const [consents, setConsents] = useState<Consents | null>(null);
  const [sessions, setSessions] = useState<AuthSessionSummary[]>([]);
  const [history, setHistory] = useState<LoginEvent[]>([]);
  const [enrol, setEnrol] = useState<{ secret: string; otpauthUri: string } | null>(null);
  const [recovery, setRecovery] = useState<string[] | null>(null);
  const [mfaCode, setMfaCode] = useState('');
  const [mfaPassword, setMfaPassword] = useState('');
  const [password, setPassword] = useState('');

  const load = useCallback(async () => {
    await Promise.all([
      mobileApiClient.getConsents().then((r) => setConsents(r.data)).catch((err) => setError((err as Error).message)),
      mobileApiClient.sessions().then((r) => setSessions(r.data)).catch(() => undefined),
      mobileApiClient.loginHistory().then((r) => setHistory(r.data)).catch(() => undefined),
    ]);
  }, [setError]);

  useFocusEffect(
    useCallback(() => {
      if (signedIn) void load();
    }, [signedIn, load]),
  );

  return (
    <Screen onRefresh={signedIn ? load : undefined}>
      <SignInGate signedIn={signedIn} what="account settings">
        {error && <MobileErrorBanner message={error} />}
        {message && <Notice tone="success">{message}</Notice>}

        <Card title="Two-factor authentication" subtitle="Protect sign-in with an authenticator app (TOTP).">
          <Button
            small variant="secondary" icon="shield-checkmark-outline" label="Set up 2FA" disabled={busy}
            onPress={() => void run(async () => {
              setEnrol((await mobileApiClient.enrolMfa()).data);
              setRecovery(null);
              return 'Add the key to your authenticator app, then confirm with a 6-digit code.';
            })}
          />
          {enrol && (
            <>
              <Muted>Manual key (long-press to copy)</Muted>
              <Field value={enrol.secret} multiline selectTextOnFocus />
              <Field label="6-digit code" value={mfaCode} onChangeText={setMfaCode} keyboardType="number-pad" />
              <Button label="Confirm & enable" disabled={busy || !mfaCode.trim()} onPress={() => void run(async () => {
                setRecovery((await mobileApiClient.confirmMfa(mfaCode.trim())).data.recoveryCodes);
                setEnrol(null);
                setMfaCode('');
                return '2FA enabled. Save your recovery codes now.';
              })} />
            </>
          )}
          {recovery && (
            <>
              <Strong>Recovery codes (shown once)</Strong>
              <Field value={recovery.join('\n')} multiline selectTextOnFocus />
              <Button small variant="secondary" label="Share / save codes" onPress={() => void run(async () => {
                await shareTextFile('recovery-codes.txt', recovery.join('\n'), 'text/plain');
              })} />
            </>
          )}
          <Muted>To turn 2FA off or get new recovery codes, enter a current code.</Muted>
          <Field label="Password (to disable)" value={mfaPassword} onChangeText={setMfaPassword} secureTextEntry />
          {!enrol && <Field label="Authenticator code" value={mfaCode} onChangeText={setMfaCode} keyboardType="number-pad" />}
          <Row2>
            <Button flex small variant="sell" label="Disable 2FA" disabled={busy || !mfaPassword || !mfaCode.trim()} onPress={() => void run(async () => {
              await mobileApiClient.disableMfa(mfaPassword, mfaCode.trim());
              setMfaPassword('');
              setMfaCode('');
              return '2FA disabled.';
            })} />
            <Button flex small variant="secondary" label="New recovery codes" disabled={busy || !mfaCode.trim()} onPress={() => void run(async () => {
              setRecovery((await mobileApiClient.regenerateMfaRecovery(mfaCode.trim())).data.recoveryCodes);
              setMfaCode('');
              return 'New recovery codes created; the old ones no longer work.';
            })} />
          </Row2>
        </Card>

        <Card title="Consents" subtitle="Each change is recorded with a version and timestamp. You can withdraw any time.">
          {ITEMS.map((c) => (
            <Toggle
              key={c.key}
              label={c.label}
              hint={`${c.hint} ${consents?.[c.key] ? `Updated ${new Date(consents[c.key].at).toLocaleDateString()}` : 'Not recorded yet.'}`}
              value={Boolean(consents?.[c.key]?.granted)}
              onChange={(v) => void run(async () => {
                setConsents((await mobileApiClient.setConsent(c.key, v)).data);
              })}
            />
          ))}
        </Card>

        <Card title="Your data">
          <Button small variant="secondary" icon="download-outline" label="Export my data (JSON)" disabled={busy} onPress={() => void run(async () => {
            const res = await mobileApiClient.exportMyData();
            await shareTextFile(`my-data-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(res.data, null, 2), 'application/json');
          })} />
          <Button small variant="secondary" icon="download-outline" label="Export journal (CSV)" disabled={busy} onPress={() => void run(async () => {
            const res = await mobileApiClient.exportJournalCsv();
            await shareTextFile(res.data.filename, res.data.content, res.data.contentType);
          })} />
        </Card>

        <Card title="Active sessions">
          {sessions.length === 0 && <Muted>No active sessions found.</Muted>}
          {sessions.map((s) => (
            <ListRow
              key={s.id}
              title={s.deviceName || s.userAgent || 'Unknown device'}
              subtitle={`${s.ipAddress ?? 'Unknown IP'} · ${dateTime(s.createdAt)}`}
              right={<Button small variant="secondary" label="Revoke" disabled={busy} onPress={() => void run(async () => {
                await mobileApiClient.revokeSession(s.id);
                setSessions((all) => all.filter((x) => x.id !== s.id));
                return 'Session revoked.';
              })} />}
            />
          ))}
          <Button variant="secondary" label="Sign out of all devices" disabled={busy} onPress={() => void run(async () => {
            await mobileApiClient.logoutAll();
            await clearTokens();
            router.replace('/login');
          })} />
        </Card>

        <Card title="Login history">
          {history.length === 0 && <Muted>No sign-in attempts recorded yet.</Muted>}
          {history.slice(0, 15).map((e) => (
            <ListRow
              key={e.id}
              title={e.outcome}
              subtitle={`${e.ipAddress ?? 'Unknown IP'} · ${dateTime(e.createdAt)}`}
              right={<Strong color={e.outcome === 'SUCCESS' ? colors.bullish : colors.bearish}>{e.outcome === 'SUCCESS' ? '✓' : '✕'}</Strong>}
            />
          ))}
        </Card>

        <AlertChannels />

        <Card title="Delete account" subtitle="Staff process the request after retention checks; you can cancel until then.">
          <Field label="Confirm with password" value={password} onChangeText={setPassword} secureTextEntry />
          <Row2>
            <Button flex variant="sell" label="Request deletion" disabled={busy || !password} onPress={() => void run(async () => {
              const res = await mobileApiClient.requestAccountDeletion(password);
              setPassword('');
              return `Deletion requested ${dateTime(res.data.deletionRequestedAt)}.`;
            })} />
            <Button flex variant="secondary" label="Cancel request" disabled={busy} onPress={() => void run(async () => {
              await mobileApiClient.cancelAccountDeletion();
              return 'Deletion request cancelled.';
            })} />
          </Row2>
        </Card>
      </SignInGate>
    </Screen>
  );
}
