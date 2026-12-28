import { useState } from 'react';
import { useRouter } from 'expo-router';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { Divider, Surface, Text } from 'react-native-paper';
import { Ionicons } from '@expo/vector-icons';
import { colors, radii, spacing, tints } from '@atp/ui-tokens';
import { useLiveMarket } from '../src/lib/live';
import { TelegramBanner } from '../src/components/TelegramBanner';
import { BarList } from '../src/components/MobileCharts';
import { HomeSummary } from '../src/components/HomeSummary';
import { MobileErrorBanner, MobileLoader, SectionHeader, StatusBadge, SurfaceCard, SymbolAvatar } from '../src/components/MobilePrimitives';
import { sourceName } from '../src/components/ui';
import { BriefingCard } from '../src/components/BriefingCard';

export default function HomeScreen() {
  const router = useRouter();
  const { overview, connected, error, reload: fetchOnce } = useLiveMarket();
  const [refreshing, setRefreshing] = useState(false);
  const openChart = (symbol: string) => router.push(`/chart?symbol=${encodeURIComponent(symbol)}` as never);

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
    { label: 'Paper trade', icon: 'wallet-outline', route: '/paper-trading' },
    { label: 'AI assistant', icon: 'chatbubbles-outline', route: '/assistant' },
    { label: 'Alerts', icon: 'notifications-outline', route: '/alerts' },
    { label: 'All tools', icon: 'grid-outline', route: '/more' },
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
    <Pressable key={m.symbol} accessibilityRole="button" onPress={() => openChart(m.symbol)} style={styles.moverRow}>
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
    </Pressable>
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
          {overview ? ` · ${sourceName(overview.source)} · ${new Date(overview.timestamp).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : ' · waiting for feed…'}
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
              <Pressable onPress={() => openChart('NIFTY')}>
              <SurfaceCard glow style={styles.heroCard}>
                <Text style={styles.kpiLabel}>NIFTY 50 · tap for chart</Text>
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
              </Pressable>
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

            <BriefingCard />
            <TelegramBanner />

            {otherIndices.length > 0 && (
              <>
                <SectionHeader title="Indices" />
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.indexRow}>
                  {otherIndices.map((idx) => {
                    const up = idx.change >= 0;
                    return (
                      <Pressable key={idx.symbol} onPress={() => openChart(idx.symbol)}>
                      <Surface style={styles.kpiCard} elevation={1}>
                        <Text style={styles.kpiLabel}>{idx.name}</Text>
                        <Text style={styles.kpiPrice}>{idx.lastPrice.toLocaleString('en-IN')}</Text>
                        <Text style={[styles.kpiChange, { color: up ? colors.bullish : colors.bearish }]}>
                          {up ? '▲ +' : '▼ '}{idx.changePercent}%
                        </Text>
                      </Surface>
                      </Pressable>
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

            {overview.topVolume && overview.topVolume.length > 0 && (
              <>
                <SectionHeader title="Top volume" />
                <SurfaceCard style={{ paddingVertical: spacing.sm }}>
                  {overview.topVolume.map((v) => mover(v, v.changePercent >= 0))}
                </SurfaceCard>
              </>
            )}

            {overview.topSectors && overview.topSectors.length > 0 && (
              <>
                <SectionHeader title="Sectors" />
                <SurfaceCard>
                  <BarList
                    diverging
                    format={(v) => (v >= 0 ? '+' : '') + v.toFixed(2) + '%'}
                    rows={overview.topSectors.map((x) => ({ label: x.sector, value: x.avgChangePercent, sub: `${x.stockCount} stocks` }))}
                  />
                </SurfaceCard>
              </>
            )}

            {overview.stocks && overview.stocks.length > 0 && (
              <>
                <SectionHeader title={`Heatmap (${overview.stocks.length})`} />
                <View style={styles.heatmap}>
                  {[...overview.stocks].sort((a, b) => b.changePercent - a.changePercent).map((st) => (
                    <Pressable
                      key={st.symbol}
                      accessibilityLabel={`${st.symbol} ${st.changePercent} percent`}
                      onPress={() => openChart(st.symbol)}
                      style={[styles.heat, { backgroundColor: st.changePercent >= 0 ? tints.bullish : tints.bearish }]}
                    >
                      <Text style={styles.heatSymbol} numberOfLines={1}>{st.symbol}</Text>
                      <Text style={[styles.pctText, { color: st.changePercent >= 0 ? colors.bullish : colors.bearish }]}>
                        {st.changePercent >= 0 ? '+' : ''}{st.changePercent}%
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </>
            )}
          </>
        )
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  heatmap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  heat: { width: '23.5%', flexGrow: 1, paddingVertical: 8, borderRadius: radii.sm, alignItems: 'center' },
  heatSymbol: { color: colors.textPrimary, fontSize: 11, fontWeight: '800', paddingHorizontal: 2 },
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
