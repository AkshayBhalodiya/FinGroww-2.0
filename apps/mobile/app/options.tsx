import { useCallback, useEffect, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SegmentedButtons, Surface } from 'react-native-paper';
import { OptionChainSnapshotDto, OptionType, SetupDirection, StrategyPayoffResponse } from '@atp/types';
import { colors, radii, spacing, tints } from '@atp/ui-tokens';
import { mobileApiClient } from '../src/lib/secure-api';
import { MobileErrorBanner, MobileLoader, StatusBadge } from '../src/components/MobilePrimitives';
import { BarList, OiBars } from '../src/components/MobileCharts';
import { Notice, Button, Choices, Field, Metrics, Muted, Row2, inr, sourceName } from '../src/components/ui';
import { StrategyBuilder } from '../src/components/StrategyBuilder';

export default function OptionsScreen() {
  const [underlying, setUnderlying] = useState<'NIFTY' | 'BANKNIFTY'>('NIFTY');
  const [chain, setChain] = useState<OptionChainSnapshotDto | null>(null);
  const [expandedStrike, setExpandedStrike] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expiries, setExpiries] = useState<string[]>([]);
  const [expiry, setExpiry] = useState<string | undefined>(undefined);
  const [legType, setLegType] = useState<'CE' | 'PE'>('CE');
  const [legSide, setLegSide] = useState<SetupDirection>(SetupDirection.BUY);
  const [legStrike, setLegStrike] = useState('');
  const [premium, setPremium] = useState('');
  const [lots, setLots] = useState('1');
  const [payoff, setPayoff] = useState<StrategyPayoffResponse | null>(null);
  const lotSize = underlying === 'NIFTY' ? 65 : 30;

  useEffect(() => {
    let alive = true;
    setExpiries([]);
    setExpiry(undefined);
    mobileApiClient
      .getOptionContracts(underlying)
      .then((r) => {
        if (!alive) return;
        setExpiries(r.data.expiries);
        setExpiry(r.data.expiries[0]);
      })
      .catch((err) => alive && setError((err as Error).message));
    return () => {
      alive = false;
    };
  }, [underlying]);

  // A new chain starts the payoff ticket at the at-the-money strike and its premium.
  const atmRow = chain?.strikes.reduce((b, r) => (Math.abs(r.strike - chain.spotPrice) < Math.abs(b.strike - chain.spotPrice) ? r : b), chain.strikes[0]);
  const legRow = chain?.strikes.find((r) => r.strike === Number(legStrike));
  useEffect(() => {
    setLegStrike(atmRow ? String(atmRow.strike) : '');
    setPayoff(null);
  }, [chain?.underlying, chain?.timestamp]);
  useEffect(() => {
    const ltp = legType === 'CE' ? legRow?.ce?.ltp : legRow?.pe?.ltp;
    setPremium(ltp !== undefined ? String(ltp) : '');
  }, [legStrike, legType, chain?.timestamp]);

  async function runPayoff() {
    if (!chain) return;
    try {
      const res = await mobileApiClient.calculatePayoff(
        [{ optionType: legType === 'CE' ? OptionType.CE : OptionType.PE, side: legSide, strike: Number(legStrike), premium: Number(premium), lots: Number(lots), lotSize }],
        chain.spotPrice,
      );
      setPayoff(res.data);
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  const loadChain = useCallback(async () => {
    try {
      const res = await mobileApiClient.getOptionChain(underlying, expiry);
      setChain(res.data);
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [underlying, expiry]);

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

      {expiries.length > 0 && expiry && (
        <Choices scroll label="Expiry" value={expiry} onChange={setExpiry} options={expiries.map((x) => ({ value: x, label: x }))} />
      )}

      {error && <MobileErrorBanner message={error} onRetry={loadChain} />}

      <Notice tone="warning">These option prices, OI and Greeks are calculated by this app, not taken from the market. Do not trade on them.</Notice>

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
            <Text style={styles.sourceText}>Source: {sourceName(chain.source)} · {new Date(chain.timestamp).toLocaleString()}</Text>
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

            <StrategyBuilder chain={chain} />

            <View style={[styles.card, { gap: spacing.md }]}>
              <Text style={styles.summaryVal}>Payoff calculator</Text>
              <Choices<'CE' | 'PE'> value={legType} onChange={setLegType} options={[{ value: 'CE', label: 'Call (CE)' }, { value: 'PE', label: 'Put (PE)' }]} />
              <Choices<SetupDirection> value={legSide} onChange={setLegSide} options={[{ value: SetupDirection.BUY, label: 'Buy' }, { value: SetupDirection.SELL, label: 'Sell' }]} />
              <Row2>
                <Field label="Strike" value={legStrike} onChangeText={setLegStrike} keyboardType="number-pad" />
                <Field label="Premium ₹" value={premium} onChangeText={setPremium} keyboardType="decimal-pad" />
                <Field label="Lots" value={lots} onChangeText={setLots} keyboardType="number-pad" />
              </Row2>
              <Muted>Lot size {lotSize}. Premium fills from the chain above and can be edited.</Muted>
              <Button label="Calculate payoff" disabled={!(Number(legStrike) > 0 && Number(premium) > 0 && Number(lots) >= 1)} onPress={() => void runPayoff()} />
              {payoff && (
                <>
                  <Metrics
                    items={[
                      { label: 'Max profit', value: typeof payoff.maxProfit === 'number' ? inr(payoff.maxProfit) : String(payoff.maxProfit), color: colors.bullish },
                      { label: 'Max loss', value: typeof payoff.maxLoss === 'number' ? inr(payoff.maxLoss) : String(payoff.maxLoss), color: colors.bearish },
                      { label: 'Net premium', value: inr(payoff.netPremium) },
                      { label: 'Breakeven', value: payoff.breakevens.join(', ') || 'None' },
                    ]}
                  />
                  {payoff.warnings?.map((w) => <Muted key={w} color={colors.warning}>{w}</Muted>)}
                  <Muted>P&L at expiry by spot level</Muted>
                  <BarList
                    diverging
                    format={(v) => (v >= 0 ? '+' : '−') + '₹' + Math.abs(Math.round(v)).toLocaleString('en-IN')}
                    rows={payoff.points.filter((_, i) => i % Math.ceil(payoff.points.length / 12) === 0).map((p) => ({ label: String(p.spot), value: p.pnl }))}
                  />
                </>
              )}
            </View>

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
