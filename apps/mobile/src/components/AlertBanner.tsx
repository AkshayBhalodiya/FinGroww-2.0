import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { io } from 'socket.io-client';
import { colors, radii, spacing } from '@atp/ui-tokens';
import { apiBaseUrl } from '../lib/secure-api';

/** In-app banner for price alerts fired by the server; tap to open the alerts screen. */
export function AlertBanner() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [text, setText] = useState<string | null>(null);

  useEffect(() => {
    const socket = io(`${apiBaseUrl}/ws`, { transports: ['websocket', 'polling'] });
    let timer: ReturnType<typeof setTimeout> | undefined;
    socket.on('alert.triggered', (e: { symbol: string; price: number }) => {
      setText(`Alert: ${e.symbol} reached ₹${e.price}`);
      clearTimeout(timer);
      timer = setTimeout(() => setText(null), 6000);
    });
    return () => {
      clearTimeout(timer);
      socket.disconnect();
    };
  }, []);

  if (!text) return null;
  return (
    <Pressable
      accessibilityRole="alert"
      onPress={() => {
        setText(null);
        router.push('/alerts');
      }}
      style={[styles.banner, { top: insets.top + spacing.sm }]}
    >
      <Text style={styles.text}>{text}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  banner: { position: 'absolute', left: spacing.lg, right: spacing.lg, padding: spacing.md, borderRadius: radii.md, backgroundColor: colors.bgElevated, borderWidth: 1, borderColor: colors.bullish },
  text: { color: colors.bullish, fontSize: 13, fontWeight: '800' },
});
