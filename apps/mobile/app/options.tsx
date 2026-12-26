import { useCallback, useEffect, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SegmentedButtons, Surface } from 'react-native-paper';
import { OptionChainSnapshotDto } from '@atp/types';
import { colors, radii, spacing, tints } from '@atp/ui-tokens';
import { mobileApiClient } from '../src/lib/secure-api';
import { MobileErrorBanner, MobileLoader, StatusBadge } from '../src/components/MobilePrimitives';
import { OiBars } from '../src/components/MobileCharts';

export default function OptionsScreen() {
  const [underlying, setUnderlying] = useState<'NIFTY' | 'BANKNIFTY'>('NIFTY');
  const [chain, setChain] = useState<OptionChainSnapshotDto | null>(null);
  const [expandedStrike, setExpandedStrike] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadChain = useCallback(async () => {
    try {
      const res = await mobileApiClient.getOptionChain(underlying);
      setChain(res.data);
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [underlying]);

  useEffect(() => {
    setLoading(true);
    setExpandedStrike(null);
    void loadChain();
  }, [loadChain]);

  async function onRefresh() {
    setRefreshing(true);
    await loadChain();
    setRefreshing(false);
  }

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.brandPrimary} />
      }
    >
      <SegmentedButtons
        value={underlying}
        onValueChange={(v) => setUnderlying(v as 'NIFTY' | 'BANKNIFTY')}
        buttons={[
          {
            value: 'NIFTY',
            label: 'NIFTY 50',
            checkedColor: '#ffffff',
            uncheckedColor: colors.textSecondary,
            style: underlying === 'NIFTY' ? { backgroundColor: colors.brandPrimary } : { backgroundColor: colors.bgSurface },
          },
          {
            value: 'BANKNIFTY',
            label: 'BANKNIFTY',
            checkedColor: '#ffffff',
            uncheckedColor: colors.textSecondary,
            style: underlying === 'BANKNIFTY' ? { backgroundColor: colors.brandPrimary } : { backgroundColor: colors.bgSurface },
          },
        ]}
      />

      {error && <MobileErrorBanner message={error} onRetry={loadChain} />}

      {loading ? (
        <MobileLoader label={`Loading ${underlying} option chain...`} />
      ) : (
        chain && (
          <>
            <Surface style={styles.summaryCard} elevation={1}>
              <View>
                <Text style={styles.summaryLabel}>SPOT</Text>
                <Text style={styles.summaryVal}>{chain.spotPrice.toLocaleString('en-IN')}</Text>
              </View>
              <View>
                <Text style={styles.summaryLabel}>PCR</Text>
                <Text style={styles.summaryVal}>{chain.pcr}</Text>
              </View>
              <View>
                <Text style={styles.summaryLabel}>MAX PAIN</Text>
                <Text style={styles.summaryVal}>{chain.maxPain}</Text>
              </View>
              <StatusBadge label={chain.freshness} tone={chain.freshness === 'STALE' ? 'bearish' : 'info'} />
            </Surface>
            <Text style={styles.sourceText}>Source: {chain.source} · {new Date(chain.timestamp).toLocaleString()}</Text>
            {chain.source === 'CURATED_MVP_FEED' && (
              <Text style={styles.feedWarning}>Curated sample only — not live exchange quotes.</Text>
            )}

            <View style={styles.card}>
              <Text style={styles.summaryVal}>Open interest by strike</Text>
              <OiBars
                rows={chain.strikes.map((r) => ({ strike: r.strike, ceOi: r.ce?.oi ?? 0, peOi: r.pe?.oi ?? 0 }))}
                spot={chain.spotPrice}
                maxPain={chain.maxPain}
              />
            </View>
            {chain.analytics && (
              <View style={styles.card}>
                <View style={styles.summaryCard}>
                  <View>
                    <Text style={[styles.summaryLabel, { color: colors.bullish }]}>SUPPORT</Text>
                    <Text style={styles.greekLine}>S1 {chain.analytics.support[0]}</Text>
                    <Text style={styles.greekLine}>S2 {chain.analytics.support[1]}</Text>
                  </View>
                  <View>
                    <Text style={[styles.summaryLabel, { color: colors.bearish }]}>RESISTANCE</Text>
                    <Text style={styles.greekLine}>R1 {chain.analytics.resistance[0]}</Text>
                    <Text style={styles.greekLine}>R2 {chain.analytics.resistance[1]}</Text>
                  </View>
                </View>
                <Text style={styles.summaryLabel}>MOST ACTIVE OI</Text>
                {chain.analytics.mostActiveOi.map((r) => (
                  <Text key={r.strike} style={styles.greekLine}>
                    {r.strike}: CE {r.ceOi.toLocaleString('en-IN')} ({r.ceChangeOiPercent}%) · PE {r.peOi.toLocaleString('en-IN')} ({r.peChangeOiPercent}%)
                  </Text>
                ))}
              </View>
            )}

            <View style={styles.card}>
              <View style={styles.tableHead}>
                <Text style={styles.headText}>CE LTP</Text>
                <Text style={styles.headText}>STRIKE</Text>
                <Text style={styles.headText}>PE LTP</Text>
              </View>

              {chain.strikes.map((row) => {
                const atm = chain.strikes.reduce((b, r) => (Math.abs(r.strike - chain.spotPrice) < Math.abs(b - chain.spotPrice) ? r.strike : b), chain.strikes[0].strike);
                const isAtm = row.strike === atm;
                const expanded = expandedStrike === row.strike;
                return (
                  <Pressable
                    key={row.strike}
                    onPress={() => setExpandedStrike(expanded ? null : row.strike)}
                    style={[styles.strikeBlock, isAtm && styles.atmBlock]}
                  >
                    <View style={styles.strikeRow}>
                      <Text style={[styles.ceText, styles.tabular]}>₹{row.ce?.ltp}</Text>
                      <View style={styles.strikePill}>
                        <Text style={[styles.strikeText, styles.tabular]}>
                          {row.strike} {isAtm ? '• ATM' : ''}
                        </Text>
                      </View>
                      <Text style={[styles.peText, styles.tabular]}>₹{row.pe?.ltp}</Text>
                    </View>

                    {expanded && (
                      <View style={styles.greeksDrawer}>
                        <Text style={styles.greekLine}>
                          CE: Δ {row.ce?.greeks.delta} | Θ {row.ce?.greeks.theta} | IV {row.ce?.iv}% | OI{' '}
                          {row.ce?.oi.toLocaleString('en-IN')}
                        </Text>
                        <Text style={styles.greekLine}>
                          PE: Δ {row.pe?.greeks.delta} | Θ {row.pe?.greeks.theta} | IV {row.pe?.iv}% | OI{' '}
                          {row.pe?.oi.toLocaleString('en-IN')}
                        </Text>
                      </View>
                    )}
                  </Pressable>
                );
              })}
            </View>
          </>
        )
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bgPrimary },
  content: { padding: spacing.lg, gap: spacing.lg, paddingBottom: 32 },
  tabs: { flexDirection: 'row', gap: spacing.sm },
  tab: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: radii.full,
    backgroundColor: colors.bgSurface,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    alignItems: 'center',
  },
  tabActive: { backgroundColor: tints.brand, borderColor: colors.brandPrimary },
  tabText: { color: colors.textSecondary, fontWeight: '700', fontSize: 13 },
  tabTextActive: { color: '#FFFFFF' },
  summaryCard: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: colors.bgSurface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    padding: spacing.md,
  },
  summaryLabel: { color: colors.textMuted, fontSize: 11, fontWeight: '700' },
  summaryVal: { color: colors.textPrimary, fontSize: 15, fontWeight: '800', fontVariant: ['tabular-nums'] },
  sourceText: { color: colors.textMuted, fontSize: 11, fontWeight: '600' },
  feedWarning: { color: colors.warning, fontSize: 12, fontWeight: '700' },
  card: {
    backgroundColor: colors.bgSurface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    padding: spacing.md,
  },
  tableHead: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
  },
  headText: { color: colors.textMuted, fontSize: 12, fontWeight: '700' },
  strikeBlock: {
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
    paddingVertical: 10,
  },
  atmBlock: {
    backgroundColor: 'rgba(124, 108, 255, 0.16)',
    borderRadius: radii.sm,
    paddingHorizontal: 6,
  },
  strikeRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  ceText: { color: colors.bullish, fontWeight: '700', width: 80, fontSize: 13 },
  peText: { color: colors.bearish, fontWeight: '700', width: 80, textAlign: 'right', fontSize: 13 },
  strikePill: {
    backgroundColor: colors.bgElevated,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 6,
  },
  strikeText: { color: colors.textPrimary, fontWeight: '800', fontSize: 13 },
  tabular: { fontVariant: ['tabular-nums'] },
  greeksDrawer: {
    marginTop: 8,
    padding: 8,
    borderRadius: radii.sm,
    backgroundColor: colors.bgElevated,
    gap: 4,
  },
  greekLine: { color: colors.textSecondary, fontSize: 12, fontVariant: ['tabular-nums'] },
});
