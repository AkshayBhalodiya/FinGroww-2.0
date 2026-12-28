import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { InstrumentItem, UserRole } from '@atp/types';
import { colors, radii, spacing, tints } from '@atp/ui-tokens';
import { mobileApiClient } from '../src/lib/secure-api';
import { Card, Field, IconName, ListRow, Screen, useSession } from '../src/components/ui';

type Item = { label: string; icon: IconName; route: string };

const groups: Array<{ title: string; items: Item[] }> = [
  {
    title: 'Trade',
    items: [
      { label: 'Paper trading', icon: 'wallet-outline', route: '/paper-trading' },
      { label: 'AI trade desk', icon: 'flash-outline', route: '/trade-desk' },
      { label: 'My trades', icon: 'briefcase-outline', route: '/my-trades' },
      { label: 'Options chain', icon: 'layers-outline', route: '/options' },
      { label: 'Position size', icon: 'shield-checkmark-outline', route: '/capital-guard' },
      { label: 'Chart', icon: 'stats-chart-outline', route: '/chart?symbol=NIFTY' },
    ],
  },
  {
    title: 'Research',
    items: [
      { label: 'AI assistant', icon: 'chatbubbles-outline', route: '/assistant' },
      { label: 'Watchlists', icon: 'bookmark-outline', route: '/workspace?section=watchlists' },
      { label: 'Scanners', icon: 'radio-outline', route: '/workspace?section=scanners' },
      { label: 'Screeners', icon: 'search-outline', route: '/invest' },
      { label: 'News', icon: 'newspaper-outline', route: '/discover' },
      { label: 'Alerts', icon: 'notifications-outline', route: '/alerts' },
    ],
  },
  {
    title: 'Practice & review',
    items: [
      { label: 'Strategy Lab', icon: 'stats-chart-outline', route: '/strategy-lab' },
      { label: 'Backtest', icon: 'flask-outline', route: '/workspace?section=backtest' },
      { label: 'Replay', icon: 'play-circle-outline', route: '/workspace?section=replay' },
      { label: 'Journal', icon: 'book-outline', route: '/workspace?section=journal' },
      { label: 'AI coach', icon: 'ribbon-outline', route: '/workspace?section=coach' },
      { label: 'Portfolio tools', icon: 'pulse-outline', route: '/workspace?section=portfolio' },
      { label: 'Academy', icon: 'school-outline', route: '/discover' },
    ],
  },
  {
    title: 'Account',
    items: [
      { label: 'Settings & 2FA', icon: 'cog-outline', route: '/account' },
      { label: 'Brokers & tax', icon: 'link-outline', route: '/brokers' },
      { label: 'Plans', icon: 'card-outline', route: '/subscriptions' },
      { label: 'Support', icon: 'help-buoy-outline', route: '/support' },
    ],
  },
];

const STAFF: string[] = [UserRole.SUPPORT, UserRole.ADMIN, UserRole.SUPER_ADMIN];

export default function MoreScreen() {
  const router = useRouter();
  const signedIn = useSession();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<InstrumentItem[]>([]);
  const [staff, setStaff] = useState(false);

  useEffect(() => {
    if (!signedIn) return setStaff(false);
    mobileApiClient.getMe().then((r) => setStaff(STAFF.includes(r.data.role))).catch(() => setStaff(false));
  }, [signedIn]);

  useEffect(() => {
    const q = query.trim();
    if (!q) return setResults([]);
    let alive = true;
    const timer = setTimeout(() => {
      mobileApiClient.searchInstruments(q).then((r) => alive && setResults(r.data.slice(0, 6))).catch(() => alive && setResults([]));
    }, 300);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [query]);

  const shown = groups.map((g) =>
    g.title === 'Account' && staff ? { ...g, items: [...g.items, { label: 'Admin', icon: 'construct-outline' as IconName, route: '/admin' }] } : g,
  );

  return (
    <Screen>
      <Field placeholder="Search a symbol (e.g. RELIANCE)" value={query} onChangeText={setQuery} autoCapitalize="characters" autoCorrect={false} />
      {results.length > 0 && (
        <Card>
          {results.map((r) => (
            <ListRow
              key={r.id}
              title={r.symbol}
              subtitle={`${r.name} · ${r.instrumentType}`}
              onPress={() => {
                setQuery('');
                router.push(`/chart?symbol=${encodeURIComponent(r.symbol)}` as never);
              }}
            />
          ))}
        </Card>
      )}
      {shown.map((group) => (
        <Card key={group.title} title={group.title}>
          <View style={styles.grid}>
            {group.items.map((item) => (
              <Pressable
                key={item.label}
                accessibilityRole="button"
                onPress={() => router.push(item.route as never)}
                style={({ pressed }) => [styles.tile, pressed && { opacity: 0.6 }]}
              >
                <View style={styles.icon}>
                  <Ionicons name={item.icon} size={22} color={colors.brandPrimaryHover} />
                </View>
                <Text style={styles.label}>{item.label}</Text>
              </Pressable>
            ))}
          </View>
        </Card>
      ))}
    </Screen>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: spacing.lg },
  tile: { width: '33.33%', alignItems: 'center', gap: 6 },
  icon: { width: 50, height: 50, borderRadius: radii.lg, backgroundColor: tints.brand, alignItems: 'center', justifyContent: 'center' },
  label: { color: colors.textSecondary, fontSize: 12, fontWeight: '700', textAlign: 'center' },
});
