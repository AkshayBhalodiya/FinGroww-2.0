import { useState } from 'react';
import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { colors, radii, spacing } from '@atp/ui-tokens';
import { clearTokens, mobileApiClient } from '../src/lib/secure-api';

export default function ForgotPasswordScreen() {
  const router = useRouter();
  const [step, setStep] = useState<'request' | 'reset'>('request');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function onRequest() {
    setError(null);
    try {
      const res = await mobileApiClient.forgotPassword(email.trim());
      setMessage(res.data.message);
      setStep('reset');
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function onReset() {
    setError(null);
    try {
      await mobileApiClient.resetPassword({ email: email.trim(), code: code.trim(), newPassword });
      await clearTokens();
      router.replace('/login');
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <View style={styles.container}>
      <Text style={styles.hint}>We email a 6-digit code. Resetting signs you out on every device.</Text>
      {message && <Text style={styles.hint}>{message}</Text>}
      {error && <Text style={styles.error}>{error}</Text>}
      <TextInput placeholder="Email" placeholderTextColor={colors.textMuted} autoCapitalize="none" keyboardType="email-address" value={email} onChangeText={setEmail} style={styles.input} />
      {step === 'reset' && (
        <>
          <TextInput placeholder="6-digit code" placeholderTextColor={colors.textMuted} keyboardType="number-pad" maxLength={6} value={code} onChangeText={setCode} style={styles.input} />
          <TextInput placeholder="New password (min 8)" placeholderTextColor={colors.textMuted} secureTextEntry value={newPassword} onChangeText={setNewPassword} style={styles.input} />
        </>
      )}
      <Pressable onPress={step === 'request' ? onRequest : onReset} style={styles.button}>
        <Text style={styles.buttonText}>{step === 'request' ? 'Send reset code' : 'Set new password'}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: spacing.lg, gap: spacing.md, backgroundColor: colors.bgPrimary },
  input: { backgroundColor: colors.bgElevated, borderColor: colors.borderSubtle, borderWidth: 1, borderRadius: radii.md, color: colors.textPrimary, padding: spacing.md },
  button: { backgroundColor: colors.brandPrimary, padding: spacing.md, borderRadius: radii.full, alignItems: 'center' },
  buttonText: { color: '#FFFFFF', fontWeight: '600' },
  hint: { color: colors.textSecondary, fontSize: 13 },
  error: { color: '#FFB4C0' },
});
