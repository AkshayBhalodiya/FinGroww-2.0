import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'expo-router';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { Divider, Surface, Text } from 'react-native-paper';
import { Ionicons } from '@expo/vector-icons';
import { io } from 'socket.io-client';
import { MarketOverviewData } from '@atp/types';
import { colors, radii, spacing, tints } from '@atp/ui-tokens';
import { mobileApiClient } from '../src/lib/secure-api';
import { TelegramBanner } from '../src/components/TelegramBanner';
import { BarList } from '../src/components/MobileCharts';
import { HomeSummary } from '../src/components/HomeSummary';
import { MobileErrorBanner, MobileLoader, SectionHeader, StatusBadge, SurfaceCard, SymbolAvatar } from '../src/components/MobilePrimitives';

declare const process: { env: Record<string, string | undefined> };

export default function HomeScreen() {
  const router = useRouter();
  const [overview, setOverview] = useState<MarketOverviewData | null>(null);
  const [connected, setConnected] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchOnce = useCallback(async () => {
    try {
      const res = await mobileApiClient.getMarketOverview();
      setOverview(res.data);
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    }
  }, []);

  useEffect(() => {
    void fetchOnce();
    const baseUrl = (process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:4000').replace(/\/+$/, '');
    const socket = io(`${baseUrl}/ws`, {
      transports: ['websocket', 'polling'],
      reconnectionDelay: 1000,
    });

    socket.on('connect', () => setConnected(true));
    socket.on('disconnect', () => setConnected(false));
    socket.on('market.overview.updated', (data: MarketOverviewData) => {
      setOverview(data);
      setError(null);
    });

    const poll = setInterval(() => {
      if (!socket.connected) {
        void fetchOnce();
      }
    }, 1000);

    return () => {
      clearInterval(poll);
      socket.disconnect();
    };
  }, [fetchOnce]);

  async function onRefresh() {
    setRefreshing(true);
    await fetchOnce();
    setRefreshing(false);
  }

  const totalBreadth = overview
    ? Math.max(1, overview.breadth.advances + overview.breadth.declines + overview.breadth.unchanged)
    : 1;
  const advPct = overview ? Math.round((overview.breadth.advances / totalBreadth) * 100) : 50;
  const mainIndex = overview?.indices.find((index) => index.symbol === 'NIFTY');
  const otherIndices = overview?.indices.filter((index) => index.symbol !== 'NIFTY') ?? [];
  const breadthLabel = overview
    ? overview.breadth.advances > overview.breadth.declines
      ? 'Positive breadth'
      : overview.breadth.advances < overview.breadth.declines
        ? 'Negative breadth'
        : 'Balanced breadth'
    : 'Waiting for market data';

  const shortcuts: { label: string; icon: React.ComponentProps<typeof Ionicons>['name']; route: string }[] = [
    { label: 'Trade ideas', icon: 'flash-outline', route: '/trade-desk' },
    { label: 'Screeners', icon: 'search-outline', route: '/invest' },
    { label: 'Mutual funds', icon: 'pie-chart-outline', route: '/invest' },
    { label: 'IPO', icon: 'sparkles-outline', route: '/invest' },
    { label: 'Options', icon: 'layers-outline', route: '/options' },
    { label: 'News', icon: 'newspaper-outline', route: '/discover' },
    { label: 'Results', icon: 'bar-chart-outline', route: '/discover' },
    { label: 'Academy', icon: 'school-outline', route: '/discover' },
  ];

  const mover = (m: { symbol: string; lastPrice: number; changePercent: number }, up: boolean) => (
    <View key={m.symbol} style={styles.moverRow}>
      <SymbolAvatar symbol={m.symbol} tone={up ? 'up' : 'down'} />
      <View style={{ flex: 1 }}>
        <Text style={styles.symbol}>{m.symbol}</Text>
        <Text style={styles.moverSub}>NSE · ₹{m.lastPrice.toLocaleString('en-IN')}</Text>
      </View>
      <View style={[styles.pctPill, { backgroundColor: up ? tints.bullish : tints.bearish }]}>
        <Text style={[styles.pctText, { color: up ? colors.bullish : colors.bearish }]}>
          {m.changePercent >= 0 ? '+' : ''}
          {m.changePercent}%
        </Text>
      </View>
    </View>
  );

  const heroUp = (mainIndex?.change ?? 0) >= 0;

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.brandPrimary} />
      }
    >
      <Surface style={styles.statusRow} elevation={1}>
        <View style={[styles.dot, {
          backgroundColor: overview?.freshness === 'LIVE'
            ? colors.bullish
            : overview?.freshness === 'STALE' ? colors.bearish : colors.warning,
        }]} />
        <Text style={styles.statusText} numberOfLines={1}>
          {connected ? 'Live stream' : 'Snapshot'}
          {overview ? ` · ${overview.source} · ${new Date(overview.timestamp).toLocaleTimeString()}` : ' · waiting for feed…'}
        </Text>
        {overview && (
          <StatusBadge
            label={overview.freshness}
            tone={overview.freshness === 'LIVE' ? 'bullish' : 'info'}
          />
        )}
      </Surface>

      {error && !overview && <MobileErrorBanner message={error} onRetry={fetchOnce} />}

      {!overview && !error ? (
        <MobileLoader label="Loading market snapshot..." />
      ) : (
        overview && (
          <>
            {mainIndex && (
              <SurfaceCard glow style={styles.heroCard}>
                <Text style={styles.kpiLabel}>NIFTY 50</Text>
                <Text style={styles.heroPrice}>{mainIndex.lastPrice.toLocaleString('en-IN')}</Text>
                <View style={styles.heroRow}>
                  <View style={[styles.pctPill, { backgroundColor: heroUp ? tints.bullish : tints.bearish }]}>
                    <Text style={[styles.pctText, { color: heroUp ? colors.bullish : colors.bearish }]}>
                      {heroUp ? '▲' : '▼'} {Math.abs(mainIndex.changePercent)}%
                    </Text>
                  </View>
                  <Text style={[styles.heroChange, { color: heroUp ? colors.bullish : colors.bearish }]}>
                    {heroUp ? '+' : ''}{mainIndex.change} today
                  </Text>
                </View>
                <View style={styles.breadthTrack}>
                  <View style={[styles.breadthFill, { width: `${advPct}%` }]} />
                </View>
                <View style={styles.rowBetween}>
                  <Text style={[styles.breadthSmall, { color: colors.bullish }]}>{overview.breadth.advances} advancing</Text>
                  <Text style={styles.breadthSmall}>{breadthLabel}</Text>
                  <Text style={[styles.breadthSmall, { color: colors.bearish }]}>{overview.breadth.declines} declining</Text>
                </View>
              </SurfaceCard>
            )}

            <HomeSummary />

            <View style={styles.tileGrid}>
              {shortcuts.map((item) => (
                <Pressable
                  key={item.label}
                  onPress={() => router.push(item.route as never)}
                  style={({ pressed }) => [styles.tile, pressed && { opacity: 0.72 }]}
                >
                  <Surface style={styles.tileIcon} elevation={1}>
                    <Ionicons name={item.icon} size={22} color={colors.brandPrimaryHover} />
                  </Surface>
                  <Text style={styles.tileText} numberOfLines={1}>{item.label}</Text>
                </Pressable>
              ))}
            </View>

            <TelegramBanner />

            {otherIndices.length > 0 && (
              <>
                <SectionHeader title="Indices" />
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.indexRow}>
                  {otherIndices.map((idx) => {
                    const up = idx.change >= 0;
                    return (
                      <Surface key={idx.symbol} style={styles.kpiCard} elevation={1}>
                        <Text style={styles.kpiLabel}>{idx.name}</Text>
                        <Text style={styles.kpiPrice}>{idx.lastPrice.toLocaleString('en-IN')}</Text>
                        <Text style={[styles.kpiChange, { color: up ? colors.bullish : colors.bearish }]}>
                          {up ? '▲ +' : '▼ '}{idx.changePercent}%
                        </Text>
                      </Surface>
                    );
                  })}
                </ScrollView>
              </>
            )}

            <SectionHeader title="Today's movers" />
            <SurfaceCard>
              <BarList
                diverging
                format={(v) => (v >= 0 ? '+' : '') + v.toFixed(2) + '%'}
                rows={[...overview.gainers, ...overview.losers].sort((a, b) => b.changePercent - a.changePercent).map((m) => ({ label: m.symbol, value: m.changePercent, sub: '₹' + m.lastPrice.toLocaleString('en-IN') }))}
              />
            </SurfaceCard>

            <SectionHeader title="Top gainers" />
            <SurfaceCard style={{ paddingVertical: spacing.sm }}>
              {overview.gainers.map((g, i) => (
                <View key={g.symbol}>
                  {mover(g, true)}
                  {i < overview.gainers.length - 1 && <Divider style={styles.divider} />}
                </View>
              ))}
            </SurfaceCard>

            <SectionHeader title="Top losers" />
            <SurfaceCard style={{ paddingVertical: spacing.sm }}>
              {overview.losers.map((l, i) => (
                <View key={l.symbol}>
                  {mover(l, false)}
                  {i < overview.losers.length - 1 && <Divider style={styles.divider} />}
                </View>
              ))}
            </SurfaceCard>
          </>
        )
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bgPrimary },
  content: { padding: spacing.lg, gap: spacing.lg, paddingBottom: 40 },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.bgSurface,
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: radii.full,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  dot: { width: 8, height: 8, borderRadius: 99 },
  statusText: { flex: 1, color: colors.textSecondary, fontSize: 12, fontWeight: '600' },
  heroCard: { padding: spacing.xl, gap: spacing.sm, backgroundColor: colors.bgElevated },
  heroPrice: { color: colors.textPrimary, fontSize: 40, fontWeight: '900', letterSpacing: -1.2, fontVariant: ['tabular-nums'] },
  heroRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  heroChange: { fontSize: 14, fontWeight: '700', fontVariant: ['tabular-nums'] },
  pctPill: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: radii.full },
  pctText: { fontSize: 12, fontWeight: '800', fontVariant: ['tabular-nums'] },
  tileGrid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: spacing.md },
  tile: { width: '25%', alignItems: 'center', gap: 6 },
  tileIcon: {
    width: 54,
    height: 54,
    borderRadius: 18,
    backgroundColor: tints.brand,
    borderWidth: 1,
    borderColor: 'rgba(124, 108, 255, 0.25)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  divider: { backgroundColor: colors.borderSubtle, opacity: 0.65 },
  tileText: { color: colors.textSecondary, fontSize: 12, fontWeight: '700' },
  indexRow: { gap: spacing.sm },
  kpiCard: {
    width: 150,
    backgroundColor: colors.bgSurface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    padding: spacing.md,
    gap: 4,
  },
  kpiLabel: { color: colors.textMuted, fontSize: 12, fontWeight: '800', letterSpacing: 0.8 },
  kpiPrice: { color: colors.textPrimary, fontSize: 18, fontWeight: '800', fontVariant: ['tabular-nums'] },
  kpiChange: { fontSize: 12, fontWeight: '800', fontVariant: ['tabular-nums'] },
  breadthTrack: { height: 6, borderRadius: 999, backgroundColor: colors.bearish, overflow: 'hidden', marginTop: spacing.sm },
  breadthFill: { height: '100%', backgroundColor: colors.bullish, borderRadius: 999 },
  breadthSmall: { color: colors.textMuted, fontSize: 12, fontWeight: '700' },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between' },
  moverRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: 10,
  },
  symbol: { color: colors.textPrimary, fontWeight: '800', fontSize: 14 },
  moverSub: { color: colors.textMuted, fontSize: 12, marginTop: 1, fontVariant: ['tabular-nums'] },
});
