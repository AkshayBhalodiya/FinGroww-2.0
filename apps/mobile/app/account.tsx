import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { colors, radii, spacing } from '@atp/ui-tokens';
import { clearTokens, mobileApiClient } from '../src/lib/secure-api';

type Consents = Record<string, { granted: boolean; version: string; at: string }>;

const ITEMS: Array<{ key: string; label: string; hint: string }> = [
  { key: 'terms', label: 'Terms of use', hint: 'Required to use the app.' },
  { key: 'privacy', label: 'Privacy notice', hint: 'How your data is stored and used.' },
  { key: 'marketData', label: 'Market-data terms', hint: 'Data is for personal use only.' },
  { key: 'notifications', label: 'Notifications', hint: 'Alerts and reminders you configure.' },
  { key: 'brokerConnection', label: 'Broker connection', hint: 'Needed before any broker is linked.' },
];

export default function AccountScreen() {
  const router = useRouter();
  const [consents, setConsents] = useState<Consents | null>(null);
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    mobileApiClient
      .getConsents()
      .then((res) => setConsents(res.data))
      .catch((err) => setError((err as Error).message));
  }, []);

  useEffect(load, [load]);

  async function run(action: () => Promise<string | void>) {
    setError(null);
    setMessage(null);
    try {
      const msg = await action();
      if (msg) setMessage(msg);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <ScrollView style={styles.container} contentContainerStyle={{ gap: spacing.md, paddingBottom: 24 }}>
      {error && <Text style={styles.error}>{error}</Text>}
      {message && <Text style={styles.ok}>{message}</Text>}

      <View style={styles.card}>
        <Text style={styles.title}>Consents</Text>
        <Text style={styles.hint}>Every change is recorded with a version and timestamp. You can withdraw any time.</Text>
        {ITEMS.map((c) => (
          <View key={c.key} style={styles.row}>
            <View style={{ flex: 1 }}>
              <Text style={styles.label}>{c.label}</Text>
              <Text style={styles.hint}>
                {c.hint} {consents?.[c.key] ? `Updated ${new Date(consents[c.key].at).toLocaleDateString()}` : 'Not recorded yet.'}
              </Text>
            </View>
            <Switch
              value={Boolean(consents?.[c.key]?.granted)}
              onValueChange={(v) => run(async () => { setConsents((await mobileApiClient.setConsent(c.key, v)).data); })}
            />
          </View>
        ))}
      </View>

      <View style={styles.card}>
        <Text style={styles.title}>Security</Text>
        <Pressable
          style={styles.button}
          onPress={() =>
            run(async () => {
              const res = await mobileApiClient.logoutAll();
              await clearTokens();
              router.replace('/login');
              return `Signed out of ${res.data.revokedSessions} session(s).`;
            })
          }
        >
          <Text style={styles.buttonText}>Sign out of all devices</Text>
        </Pressable>
      </View>

      <View style={styles.card}>
        <Text style={styles.title}>Delete account</Text>
        <Text style={styles.hint}>Confirm with your password. Staff process the request after retention checks; you can cancel until then.</Text>
        <TextInput placeholder="Password" placeholderTextColor={colors.textMuted} secureTextEntry value={password} onChangeText={setPassword} style={styles.input} />
        <View style={{ flexDirection: 'row', gap: spacing.sm }}>
          <Pressable
            disabled={!password}
            style={[styles.button, { backgroundColor: colors.bearish, opacity: password ? 1 : 0.5 }]}
            onPress={() =>
              run(async () => {
                const res = await mobileApiClient.requestAccountDeletion(password);
                setPassword('');
                return `Deletion requested ${new Date(res.data.deletionRequestedAt).toLocaleString()}.`;
              })
            }
          >
            <Text style={styles.buttonText}>Request deletion</Text>
          </Pressable>
          <Pressable
            style={styles.button}
            onPress={() => run(async () => { await mobileApiClient.cancelAccountDeletion(); return 'Deletion request cancelled.'; })}
          >
            <Text style={styles.buttonText}>Cancel request</Text>
          </Pressable>
        </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: spacing.lg, backgroundColor: colors.bgPrimary },
  card: { backgroundColor: colors.bgSurface, borderRadius: radii.lg, borderWidth: 1, borderColor: colors.borderSubtle, padding: spacing.lg, gap: 8 },
  title: { color: colors.textPrimary, fontSize: 16, fontWeight: '800' },
  label: { color: colors.textPrimary, fontWeight: '700' },
  hint: { color: colors.textSecondary, fontSize: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: 6 },
  input: { backgroundColor: colors.bgElevated, borderColor: colors.borderSubtle, borderWidth: 1, borderRadius: radii.md, color: colors.textPrimary, padding: spacing.md },
  button: { backgroundColor: colors.brandPrimary, padding: spacing.md, borderRadius: radii.full, alignItems: 'center', alignSelf: 'flex-start' },
  buttonText: { color: '#FFFFFF', fontWeight: '600' },
  error: { color: '#FFB4C0' },
  ok: { color: colors.bullish },
});
