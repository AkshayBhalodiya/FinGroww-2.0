import { useCallback, useState } from 'react';
import { useFocusEffect, useRouter } from 'expo-router';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { PortfolioDto, PortfolioHealthDto } from '@atp/types';
import { colors, radii, spacing, tints } from '@atp/ui-tokens';
import { mobileApiClient } from '../src/lib/secure-api';
import { MobileEmptyState, MobileErrorBanner, MobileLoader, StatusBadge } from '../src/components/MobilePrimitives';
import { Allocation, BarList, Meter } from '../src/components/MobileCharts';
import { Button } from '../src/components/ui';

const inr = (n: number) => `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;

export default function PortfolioScreen() {
  const [portfolio, setPortfolio] = useState<PortfolioDto | null>(null);
  const [health, setHealth] = useState<PortfolioHealthDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const list = (await mobileApiClient.listPortfolios()).data;
      const first = list[0] ?? null;
      setPortfolio(first);
      setHealth(first ? (await mobileApiClient.getPortfolioHealth(first.id)).data : null);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);
  const router = useRouter();
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  async function refreshPrices() {
    if (!portfolio) return;
    setRefreshing(true);
    setNote(null);
    try {
      const res = (await mobileApiClient.refreshPortfolio(portfolio.id)).data;
      setPortfolio(res.portfolio);
      setHealth((await mobileApiClient.getPortfolioHealth(portfolio.id)).data);
      setNote(
        res.updated.length === 0
          ? 'No live quotes available right now; prices unchanged.'
          : `Updated ${res.updated.length} holding(s)${res.failed.length ? `; no quote for ${res.failed.join(', ')}` : ''}.`,
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setRefreshing(false);
    }
  }

  async function pull() {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }

  const up = (n: number) => (n >= 0 ? colors.bullish : colors.bearish);

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={pull} tintColor={colors.brandPrimary} />}
    >
      {error && <MobileErrorBanner message={error} onRetry={load} />}
      {loading && <MobileLoader label="Loading portfolio..." />}
      {!loading && !portfolio && (
        <MobileEmptyState title="No portfolio yet" description="Add your holdings to see value, profit and loss, and health score." />
      )}
      {!loading && (
        <Button label={portfolio ? 'Manage holdings & stress tests' : 'Add holdings'} variant={portfolio ? 'secondary' : 'primary'} onPress={() => router.push('/workspace?section=portfolio' as never)} />
      )}
      {portfolio && (
        <>
          <View style={styles.card}>
            <Text style={styles.label}>CURRENT PORTFOLIO VALUE</Text>
            <Text style={styles.big}>{inr(portfolio.totalValue)}</Text>
            <Text style={{ color: up(portfolio.dayReturn ?? 0), fontWeight: '700' }}>
              1 day return: {inr(portfolio.dayReturn ?? 0)} ({portfolio.dayReturnPercent ?? 0}%)
            </Text>
            <View style={styles.twoCol}>
              <View>
                <Text style={styles.muted}>Invested</Text>
                <Text style={styles.strong}>{inr(portfolio.totalInvested ?? 0)}</Text>
              </View>
              <View>
                <Text style={styles.muted}>Total P&L</Text>
                <Text style={[styles.strong, { color: up(portfolio.totalUnrealizedPnl) }]}>
                  {inr(portfolio.totalUnrealizedPnl)} ({portfolio.totalPnlPercent ?? 0}%)
                </Text>
              </View>
            </View>
            <View style={styles.footer}>
              <Text style={[styles.muted, portfolio.pricesStale && portfolio.holdings.length > 0 && { color: colors.bearish }]}>
                {portfolio.holdings.length === 0
                  ? 'No holdings yet'
                  : portfolio.pricesStale
                    ? 'Holdings outdated — refresh'
                    : `Updated ${portfolio.pricesAsOf ? new Date(portfolio.pricesAsOf).toLocaleString() : ''}`}
              </Text>
              <Pressable onPress={() => void refreshPrices()} disabled={refreshing} style={styles.refreshBtn}>
                <Text style={styles.refreshText}>{refreshing ? 'Refreshing…' : '⟳ Refresh'}</Text>
              </Pressable>
            </View>
            {note && <Text style={styles.muted}>{note}</Text>}
          </View>

          {portfolio.holdings.length > 0 && (
            <>
              <View style={styles.card}>
                <Text style={styles.label}>ALLOCATION BY SECTOR</Text>
                <Allocation
                  slices={Object.entries(
                    portfolio.holdings.reduce<Record<string, number>>((acc, h) => ({ ...acc, [h.sector]: (acc[h.sector] ?? 0) + h.marketValue }), {}),
                  ).map(([label, value]) => ({ label, value }))}
                />
              </View>
              <View style={styles.card}>
                <Text style={styles.label}>UNREALISED P&L BY HOLDING</Text>
                <BarList
                  diverging
                  format={(v) => (v >= 0 ? '+' : '−') + '₹' + Math.abs(Math.round(v)).toLocaleString('en-IN')}
                  rows={[...portfolio.holdings].sort((a, b) => b.unrealizedPnl - a.unrealizedPnl).map((h) => ({ label: h.symbol, value: h.unrealizedPnl }))}
                />
              </View>
            </>
          )}

          {health && (
            <View style={styles.card}>
              <Text style={styles.label}>PORTFOLIO HEALTH</Text>
              <View style={styles.rowBetween}>
                <Text style={styles.big}>{health.label ?? '—'}</Text>
                <StatusBadge label={`${health.score ?? '-'} / 10`} tone={(health.score ?? 0) >= 7 ? 'bullish' : (health.score ?? 0) >= 4.5 ? 'warning' : 'bearish'} />
              </View>
              <Text style={styles.muted}>Top holding {health.topHoldingWeightPercent}% · Diversification {health.diversificationScore}/100</Text>
              <Meter label="Health score" value={health.score ?? 0} max={10} display={String(health.score ?? '-') + ' / 10'} color={(health.score ?? 0) >= 7 ? colors.bullish : (health.score ?? 0) >= 4.5 ? colors.warning : colors.bearish} />
              <Meter label="Diversification" value={health.diversificationScore} max={100} display={health.diversificationScore + ' / 100'} />
              <Meter label="Top holding weight" value={health.topHoldingWeightPercent} max={100} display={health.topHoldingWeightPercent + '%'} color={health.topHoldingWeightPercent > 40 ? colors.bearish : colors.info} />
              {health.warnings.map((w, i) => (
                <Text key={i} style={styles.warn}>⚠ {w}</Text>
              ))}
            </View>
          )}

          {portfolio.holdings.map((h) => (
            <View key={h.id} style={[styles.card, styles.rowBetween]}>
              <View>
                <Text style={styles.strong}>{h.symbol}</Text>
                <Text style={styles.muted}>{h.quantity} × ₹{h.currentPrice}</Text>
              </View>
              <Text style={[styles.strong, { color: up(h.unrealizedPnl) }]}>{inr(h.unrealizedPnl)}</Text>
            </View>
          ))}
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bgPrimary },
  content: { padding: spacing.lg, gap: spacing.lg, paddingBottom: spacing.xxl },
  card: { backgroundColor: colors.bgSurface, borderRadius: radii.lg, borderWidth: 1, borderColor: colors.borderSubtle, padding: spacing.lg, gap: spacing.sm },
  label: { color: colors.textSecondary, fontSize: 12, fontWeight: '800', letterSpacing: 1 },
  big: { color: colors.textPrimary, fontSize: 30, fontWeight: '900', letterSpacing: -0.8, fontVariant: ['tabular-nums'] },
  strong: { color: colors.textPrimary, fontWeight: '700', fontVariant: ['tabular-nums'] },
  muted: { color: colors.textSecondary, fontSize: 12 },
  warn: { color: colors.warning, fontSize: 12 },
  twoCol: { flexDirection: 'row', gap: spacing.xxl },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  footer: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderTopWidth: 1, borderTopColor: colors.borderSubtle, paddingTop: spacing.sm },
  refreshBtn: { paddingVertical: 6, paddingHorizontal: 12, borderRadius: radii.full, borderWidth: 1, borderColor: colors.warning },
  refreshText: { color: colors.warning, fontWeight: '800' },
});
