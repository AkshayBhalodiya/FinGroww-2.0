import { useState } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { safeTelegramUrl } from '@atp/types';
import { colors, radii, spacing, tints } from '@atp/ui-tokens';

declare const process: { env: Record<string, string | undefined> };
const url = safeTelegramUrl(process.env.EXPO_PUBLIC_TELEGRAM_URL);

export function TelegramBanner() {
  const [hidden, setHidden] = useState(false);
  if (hidden) return null;
  return (
    <View style={styles.card} accessibilityLabel="Telegram announcement">
      <View style={styles.tag}><Text style={styles.tagText}>IMPORTANT</Text></View>
      <Pressable onPress={() => setHidden(true)} accessibilityLabel="Dismiss Telegram banner" style={styles.close}>
        <Text style={styles.closeText}>✕</Text>
      </Pressable>
      <Text style={styles.title}>Get signals on Telegram</Text>
      <Text style={styles.body}>Trade signals and market updates are shared on our Telegram channel.</Text>
      {url ? (
        <Pressable onPress={() => void Linking.openURL(url)} style={styles.btn}>
          <Text style={styles.btnText}>Join now</Text>
        </Pressable>
      ) : (
        <Text style={styles.soon}>Link coming soon</Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.bgSurface, borderRadius: radii.lg, borderWidth: 1, borderColor: 'rgba(34, 211, 238, 0.35)', padding: spacing.lg, paddingTop: spacing.xl, gap: spacing.sm },
  tag: { position: 'absolute', top: 0, left: spacing.lg, backgroundColor: colors.brandPrimary, paddingHorizontal: 10, paddingVertical: 2, borderBottomLeftRadius: 8, borderBottomRightRadius: 8 },
  tagText: { color: colors.textPrimary, fontSize: 11, fontWeight: '800', letterSpacing: 1 },
  close: { position: 'absolute', top: 6, right: 10, padding: 6 },
  closeText: { color: colors.textSecondary, fontSize: 14 },
  title: { color: colors.textPrimary, fontSize: 17, fontWeight: '800' },
  body: { color: colors.textSecondary, fontSize: 13 },
  btn: { alignSelf: 'flex-start', backgroundColor: colors.brandAccent, borderRadius: radii.full, paddingVertical: 9, paddingHorizontal: 20 },
  btnText: { color: '#04141A', fontWeight: '800' },
  soon: { color: colors.textMuted, fontWeight: '700' },
});
