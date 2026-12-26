import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { HomeSummaryDto, MarketMood } from '@atp/types';
import { colors, radii, spacing, tints } from '@atp/ui-tokens';
import { mobileApiClient } from '../lib/secure-api';

const moodColor: Record<MarketMood, string> = { BULLISH: colors.bullish, BEARISH: colors.bearish, SIDEWAYS: colors.warning, UNKNOWN: colors.textMuted };
const label = (m: MarketMood) => m.charAt(0) + m.slice(1).toLowerCase();

// Maps API routes to the tab screens that exist in the mobile app.
const ROUTES: Record<string, string> = {
  '/portfolio': '/portfolio',
  '/mutual-funds': '/invest',
  '/ipo': '/invest',
  '/results': '/discover',
  '/academy': '/discover',
};

export function HomeSummary() {
  const router = useRouter();
  const [data, setData] = useState<HomeSummaryDto | null>(null);

  useEffect(() => {
    let alive = true;
    const load = () => mobileApiClient.getHomeSummary().then((r) => alive && setData(r.data)).catch(() => undefined);
    void load();
    const t = setInterval(load, 60_000);
    return () => { alive = false; clearInterval(t); };
  }, []);

  if (!data) return null;
  return (
    <View style={{ gap: spacing.md }}>
      <View style={styles.moodCard}>
        <View style={[styles.moodDot, { backgroundColor: moodColor[data.mood] }]} />
        <View style={{ flex: 1 }}>
          <Text style={styles.muted}>Market is</Text>
          <Text style={[styles.mood, { color: moodColor[data.mood] }]}>{label(data.mood)}</Text>
          <Text style={styles.muted}>{data.moodReason}</Text>
        </View>
      </View>

      {data.priorities.length > 0 && (
        <View style={styles.card}>
          <View style={styles.rowBetween}>
            <Text style={styles.title}>My priorities</Text>
            <Text style={styles.muted}>{data.prioritiesCompletePercent}% complete</Text>
          </View>
          {data.priorities.map((p) => (
            <Pressable
              key={p.id}
              onPress={() => router.push((ROUTES[p.route] ?? '/') as never)}
              style={[styles.priority, { borderLeftColor: p.done ? colors.bullish : colors.warning }]}
            >
              <View style={{ flex: 1 }}>
                <Text style={styles.strong}>{p.title}</Text>
                <Text style={styles.muted}>{p.detail}</Text>
              </View>
              <Text style={{ color: colors.bullish, fontWeight: '800' }}>{p.done ? '✓' : '›'}</Text>
            </Pressable>
          ))}
        </View>
      )}

      {data.buzz.length > 0 && (
        <View style={{ gap: spacing.sm }}>
          <Text style={styles.title}>Stocks in buzz</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: spacing.sm }}>
            {data.buzz.map((b) => {
              const c = b.direction === 'UP' ? colors.bullish : colors.bearish;
              return (
                <View key={b.symbol} style={[styles.pill, { borderColor: c }]}>
                  <Text style={styles.strong}>{b.symbol}</Text>
                  <Text style={{ color: c, fontWeight: '700', fontVariant: ['tabular-nums'] }}>{b.direction === 'UP' ? '▲' : '▼'} {b.changePercent}%</Text>
                </View>
              );
            })}
          </ScrollView>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  mood: { fontSize: 24, fontWeight: '900', letterSpacing: -0.5 },
  moodCard: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, backgroundColor: colors.bgSurface, borderRadius: radii.lg, borderWidth: 1, borderColor: colors.borderSubtle, padding: spacing.lg },
  moodDot: { width: 12, height: 44, borderRadius: 6 },
  muted: { color: colors.textSecondary, fontSize: 12 },
  title: { color: colors.textPrimary, fontSize: 17, fontWeight: '800', letterSpacing: -0.3 },
  strong: { color: colors.textPrimary, fontWeight: '700' },
  card: { backgroundColor: colors.bgSurface, borderRadius: radii.lg, borderWidth: 1, borderColor: colors.borderSubtle, padding: spacing.lg, gap: spacing.sm },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  priority: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, backgroundColor: colors.bgElevated, borderRadius: radii.md, padding: spacing.md, borderLeftWidth: 3 },
  pill: { flexDirection: 'row', gap: spacing.sm, alignItems: 'center', paddingVertical: 9, paddingHorizontal: 14, borderRadius: 999, borderWidth: 1, backgroundColor: tints.glass },
});
