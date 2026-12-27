import { useCallback, useState } from 'react';
import { useFocusEffect, useRouter } from 'expo-router';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { Button, SegmentedButtons, Surface, TextInput } from 'react-native-paper';
import { Ionicons } from '@expo/vector-icons';
import { OtpPurpose } from '@atp/types';
import { colors, radii, spacing, tints } from '@atp/ui-tokens';
import { clearTokens, getAccessToken, mobileApiClient, saveTokens, storage } from '../src/lib/secure-api';
import { MobileErrorBanner, StatusBadge } from '../src/components/MobilePrimitives';

export default function AccountScreen() {
  const router = useRouter();
  const [mode, setMode] = useState<'login' | 'register' | 'verify'>('login');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [otp, setOtp] = useState('');
  const [mfaCode, setMfaCode] = useState('');
  const [signedIn, setSignedIn] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      void getAccessToken().then((t) => setSignedIn(Boolean(t)));
    }, []),
  );

  async function onLogin() {
    setError(null);
    setLoading(true);
    try {
      const res = await mobileApiClient.login({
        email,
        password,
        deviceName: 'Mobile App',
        ...(mfaCode.trim() ? { mfaCode: mfaCode.trim() } : {}),
      });
      await saveTokens(res.data.tokens.accessToken, res.data.tokens.refreshToken);
      setSignedIn(true);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  async function onRegister() {
    setError(null);
    setLoading(true);
    try {
      await mobileApiClient.register({ displayName, email, password });
      setMode('verify');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  async function onVerifyOtp() {
    setError(null);
    setLoading(true);
    try {
      const res = await mobileApiClient.verifyOtp({
        identifier: email,
        code: otp,
        purpose: OtpPurpose.REGISTER,
      });
      await saveTokens(res.data.tokens.accessToken, res.data.tokens.refreshToken);
      setSignedIn(true);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  async function onSignOut() {
    const refreshToken = await storage.get('atp_refresh_token');
    // Revoke the server session too; signing out locally still works if the request fails.
    if (refreshToken) await mobileApiClient.logout({ refreshToken }).catch(() => undefined);
    await clearTokens();
    setSignedIn(false);
  }

  if (signedIn) {
    return (
      <View style={styles.container}>
        <Surface style={styles.card} elevation={2}>
          <View style={styles.sessionHeader}>
            <StatusBadge label="ACTIVE SESSION" tone="bullish" />
            <Ionicons name="shield-checkmark-outline" size={20} color={colors.bullish} />
          </View>
          <Text style={styles.title}>You are signed in</Text>
          <Text style={styles.subtitle}>
            Your session is stored securely on this device.
          </Text>
          <Button
            mode="outlined"
            icon="cog-outline"
            textColor={colors.textPrimary}
            style={{ borderColor: colors.borderSubtle, borderRadius: radii.full }}
            onPress={() => router.push('/account')}
          >
            Privacy & account settings
          </Button>
          <Button
            mode="contained"
            icon="logout"
            buttonColor={colors.bearish}
            textColor="#ffffff"
            style={{ borderRadius: radii.full }}
            onPress={onSignOut}
          >
            Sign Out
          </Button>
        </Surface>
      </View>
    );
  }

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <SegmentedButtons
        value={mode === 'login' ? 'login' : 'register'}
        onValueChange={(v) => {
          setMode(v as 'login' | 'register');
          setError(null);
        }}
        buttons={[
          {
            value: 'login',
            label: 'Sign In',
            checkedColor: '#ffffff',
            uncheckedColor: colors.textSecondary,
            style: mode === 'login' ? { backgroundColor: colors.brandPrimary } : { backgroundColor: colors.bgSurface },
          },
          {
            value: 'register',
            label: 'Create Account',
            checkedColor: '#ffffff',
            uncheckedColor: colors.textSecondary,
            style: mode !== 'login' ? { backgroundColor: colors.brandPrimary } : { backgroundColor: colors.bgSurface },
          },
        ]}
      />

      {error && <MobileErrorBanner message={error} />}

      <Surface style={styles.card} elevation={1}>
        {mode === 'register' && (
          <TextInput
            mode="outlined"
            label="Display Name"
            value={displayName}
            onChangeText={setDisplayName}
            outlineColor={colors.borderSubtle}
            activeOutlineColor={colors.brandPrimary}
            textColor={colors.textPrimary}
            style={styles.paperInput}
          />
        )}

        {mode !== 'verify' ? (
          <>
            <TextInput
              mode="outlined"
              label="Email"
              autoCapitalize="none"
              keyboardType="email-address"
              value={email}
              onChangeText={setEmail}
              outlineColor={colors.borderSubtle}
              activeOutlineColor={colors.brandPrimary}
              textColor={colors.textPrimary}
              style={styles.paperInput}
            />
            <TextInput
              mode="outlined"
              label="Password (min 8 chars)"
              secureTextEntry
              value={password}
              onChangeText={setPassword}
              outlineColor={colors.borderSubtle}
              activeOutlineColor={colors.brandPrimary}
              textColor={colors.textPrimary}
              style={styles.paperInput}
            />
            {mode === 'login' && (
              <TextInput
                mode="outlined"
                label="2FA or recovery code (if enabled)"
                autoCapitalize="none"
                value={mfaCode}
                onChangeText={setMfaCode}
                outlineColor={colors.borderSubtle}
                activeOutlineColor={colors.brandPrimary}
                textColor={colors.textPrimary}
                style={styles.paperInput}
              />
            )}
            <Button
              mode="contained"
              onPress={mode === 'login' ? onLogin : onRegister}
              loading={loading}
              disabled={loading}
              buttonColor={colors.brandPrimary}
              textColor="#ffffff"
              style={styles.paperButton}
              contentStyle={{ paddingVertical: 4 }}
            >
              {mode === 'login' ? 'Sign In' : 'Create Account'}
            </Button>
            {mode === 'login' && (
              <Button mode="text" textColor={colors.brandPrimaryHover} onPress={() => router.push('/forgot-password')}>
                Forgot password?
              </Button>
            )}
          </>
        ) : (
          <>
            <Text style={styles.subtitle}>Enter the 6-digit OTP for {email}</Text>
            <TextInput
              mode="outlined"
              label="6-digit OTP"
              keyboardType="number-pad"
              maxLength={6}
              value={otp}
              onChangeText={setOtp}
              outlineColor={colors.borderSubtle}
              activeOutlineColor={colors.brandPrimary}
              textColor={colors.textPrimary}
              style={styles.paperInput}
            />
            <Button
              mode="contained"
              onPress={onVerifyOtp}
              loading={loading}
              disabled={loading}
              buttonColor={colors.brandPrimary}
              textColor="#ffffff"
              style={styles.paperButton}
              contentStyle={{ paddingVertical: 4 }}
            >
              Verify OTP
            </Button>
          </>
        )}
      </Surface>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bgPrimary, padding: spacing.lg },
  content: { gap: spacing.md },
  segment: {
    flexDirection: 'row',
    backgroundColor: colors.bgSurface,
    borderRadius: radii.full,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    padding: 4,
    gap: 4,
  },
  segBtn: { flex: 1, paddingVertical: 10, borderRadius: radii.full, alignItems: 'center' },
  segActive: { backgroundColor: tints.brand, borderWidth: 1, borderColor: colors.brandPrimary },
  segText: { color: colors.textSecondary, fontWeight: '700', fontSize: 13 },
  segTextActive: { color: '#FFFFFF' },
  card: {
    backgroundColor: colors.bgSurface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    padding: spacing.lg,
    gap: spacing.md,
  },
  sessionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  paperInput: { backgroundColor: colors.bgPrimary },
  paperButton: { borderRadius: radii.full, marginTop: 4 },
  title: { color: colors.textPrimary, fontSize: 18, fontWeight: '800' },
  subtitle: { color: colors.textSecondary, fontSize: 13 },
  input: {
    backgroundColor: colors.bgElevated,
    borderColor: colors.borderSubtle,
    borderWidth: 1,
    borderRadius: radii.md,
    color: colors.textPrimary,
    padding: spacing.md,
  },
  button: {
    backgroundColor: colors.brandPrimary,
    paddingVertical: 13,
    borderRadius: radii.full,
    alignItems: 'center',
  },
  signOutBtn: {
    backgroundColor: colors.bearish,
    paddingVertical: 12,
    borderRadius: radii.full,
    alignItems: 'center',
  },
  settingsBtn: {
    paddingVertical: 12,
    borderRadius: radii.full,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  settingsText: { color: colors.textPrimary, fontWeight: '700', fontSize: 13 },
  buttonText: { color: '#FFFFFF', fontWeight: '700', fontSize: 14 },
});
