import { useCallback, useEffect, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { IpoDto, MfPortfolioDto, MutualFundDto, PresetScreenerDto, PresetScreenerRunDto } from '@atp/types';
import { colors, radii, spacing, tints } from '@atp/ui-tokens';
import { mobileApiClient } from '../src/lib/secure-api';
import { useSession } from '../src/components/ui';
import { MobileEmptyState, MobileErrorBanner, MobileLoader, SourceBadge, StatusBadge, UnavailableCard, unavailableReason } from '../src/components/MobilePrimitives';
import { Allocation, BarList } from '../src/components/MobileCharts';

type Segment = 'screeners' | 'funds' | 'ipo';
const inr = (n: number) => `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;

export default function InvestScreen() {
  const [segment, setSegment] = useState<Segment>('screeners');
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  // Remount the sections after signing in or out; tab screens otherwise keep the old result.
  const signedIn = useSession();

  async function onRefresh() {
    setRefreshing(true);
    setReloadKey((k) => k + 1);
    setTimeout(() => setRefreshing(false), 600);
  }

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.brandPrimary} />}
    >
      <View style={styles.tabs}>
        {([['screeners', 'Screeners'], ['funds', 'Mutual funds'], ['ipo', 'IPO']] as const).map(([key, label]) => (
          <Pressable key={key} onPress={() => { setSegment(key); setError(null); }} style={[styles.tab, segment === key && styles.tabActive]}>
            <Text style={[styles.tabText, segment === key && styles.tabTextActive]}>{label}</Text>
          </Pressable>
        ))}
      </View>
      {error && <MobileErrorBanner message={error} />}
      {segment === 'screeners' && <Screeners key={`s${reloadKey}${signedIn}`} onError={setError} />}
      {segment === 'funds' && <Funds key={`f${reloadKey}${signedIn}`} onError={setError} />}
      {segment === 'ipo' && <Ipos key={`i${reloadKey}${signedIn}`} onError={setError} />}
    </ScrollView>
  );
}

function Screeners({ onError }: { onError: (m: string | null) => void }) {
  const [items, setItems] = useState<PresetScreenerDto[] | null>(null);
  const [run, setRun] = useState<PresetScreenerRunDto | null>(null);
  const [unavailable, setUnavailable] = useState<PresetScreenerDto | null>(null);

  useEffect(() => {
    mobileApiClient.listPresetScreeners().then((r) => setItems(r.data)).catch((e) => onError((e as Error).message));
  }, [onError]);

  async function open(item: PresetScreenerDto) {
    if (item.locked) {
      onError('This screener needs a Premium plan.');
      return;
    }
    onError(null);
    if (!item.available) {
      setRun(null);
      setUnavailable(item);
      return;
    }
    setUnavailable(null);
    try {
      setRun((await mobileApiClient.runPresetScreener(item.id)).data);
    } catch (e) {
      onError((e as Error).message);
    }
  }

  if (!items) return <MobileLoader label="Loading screeners..." />;
  return (
    <>
      <Text style={styles.note}>20-stock NSE universe on stored daily bars (Yahoo, DEVELOPMENT data). Not a live scan.</Text>
      {(['SIGNAL', 'GROWTH'] as const).map((g) => (
        <View key={g} style={{ gap: spacing.sm }}>
          <Text style={styles.sectionTitle}>{g === 'SIGNAL' ? 'Signal based screeners' : 'Growth screeners'}</Text>
          <View style={styles.grid}>
            {items.filter((i) => i.group === g).map((i) => (
              <Pressable key={i.id} onPress={() => void open(i)} style={styles.tile}>
                <Text style={[styles.tier, { color: i.tier === 'FREE' ? colors.bullish : colors.warning }]}>
                  {i.tier === 'FREE' ? 'FREE' : i.locked ? '🔒 ONE' : 'ONE'}
                </Text>
                <Text style={styles.tileTitle}>{i.name}</Text>
                {i.available ? <Text style={styles.muted}>{i.stockCount} stocks</Text> : <Text style={[styles.muted, { color: colors.warning }]}>{unavailableReason(i.reason)}</Text>}
              </Pressable>
            ))}
          </View>
        </View>
      ))}
      {unavailable && <UnavailableCard title={unavailable.name} reason={unavailable.reason} />}
      {run && (
        <View style={styles.card}>
          <Text style={styles.sectionTitle}>{run.screener.name}</Text>
          <Text style={styles.muted}>{run.screener.description}</Text>
          <SourceBadge source={run.source} freshness={run.freshness} label={run.label} />
          {run.skipped ? <Text style={styles.muted}>{run.skipped} skipped (missing or short history, or a split suspected)</Text> : null}
          {run.results.length === 0 && <MobileEmptyState title="No matches" description="No stocks match right now." />}
          {run.results.length > 0 && (
            <BarList diverging format={(v) => (v >= 0 ? '+' : '') + v.toFixed(2) + '%'} rows={run.results.map((r) => ({ label: r.symbol, value: r.changePercent, sub: '₹' + r.lastPrice }))} />
          )}
          {run.results.map((r) => (
            <View key={r.symbol} style={styles.row}>
              <Text style={styles.strong}>{r.symbol}</Text>
              <Text style={styles.tabular}>
                ₹{r.lastPrice} <Text style={{ color: r.changePercent >= 0 ? colors.bullish : colors.bearish }}>{r.changePercent >= 0 ? '+' : ''}{r.changePercent}%</Text>
              </Text>
              <Text style={styles.muted}>{r.metric}</Text>
            </View>
          ))}
        </View>
      )}
    </>
  );
}

function Funds({ onError }: { onError: (m: string | null) => void }) {
  const [pf, setPf] = useState<MfPortfolioDto | null>(null);
  const [catalog, setCatalog] = useState<MutualFundDto[]>([]);
  const [code, setCode] = useState('');
  const [units, setUnits] = useState('');
  const [avgNav, setAvgNav] = useState('');

  const load = useCallback(() => {
    mobileApiClient.getMfPortfolio().then((r) => setPf(r.data)).catch((e) => onError((e as Error).message));
    mobileApiClient.listMutualFunds().then((r) => { setCatalog(r.data); setCode((c) => c || r.data[0]?.schemeCode || ''); }).catch((e) => onError((e as Error).message));
  }, [onError]);
  useEffect(load, [load]);

  async function add() {
    onError(null);
    const u = Number(units);
    const n = Number(avgNav);
    if (!code || !(u > 0) || !(n > 0)) {
      onError('Choose a fund and enter positive units and average NAV.');
      return;
    }
    try {
      setPf((await mobileApiClient.addMfHolding({ schemeCode: code, units: u, avgNav: n })).data);
      setUnits('');
      setAvgNav('');
    } catch (e) {
      onError((e as Error).message);
    }
  }
  async function remove(id: string) {
    try { setPf((await mobileApiClient.removeMfHolding(id)).data); } catch (e) { onError((e as Error).message); }
  }

  if (!pf) return <MobileLoader label="Loading mutual funds..." />;
  return (
    <>
      <View style={styles.card}>
        <Text style={styles.label}>CURRENT MUTUAL FUNDS VALUE</Text>
        <Text style={styles.big}>{inr(pf.currentValue)}</Text>
        <Text style={{ color: pf.dayReturn >= 0 ? colors.bullish : colors.bearish, fontWeight: '700' }}>
          1 day return: {inr(pf.dayReturn)} ({pf.dayReturnPercent}%)
        </Text>
        <Text style={styles.muted}>Sample NAVs ({pf.source}) — not live AMFI data.</Text>
      </View>
      <View style={styles.twoCol}>
        <View style={[styles.card, { flex: 1 }]}>
          <Text style={styles.label}>MF SCORE</Text>
          <Text style={styles.big}>{pf.score || '-'}</Text>
        </View>
        <View style={[styles.card, { flex: 1 }]}>
          <Text style={styles.label}>RED FLAGS</Text>
          <Text style={[styles.big, { color: pf.redFlags.length ? colors.bearish : colors.bullish }]}>
            {pf.redFlags.length ? pf.redFlags.length : '✓ None'}
          </Text>
        </View>
      </View>
      {pf.redFlags.map((f, i) => (
        <Text key={i} style={styles.warn}>⚠ {f.fundName}: {f.flag}</Text>
      ))}
      {pf.holdings.length > 0 && (
        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Fund allocation</Text>
          <Allocation slices={pf.holdings.map((h) => ({ label: h.fund.name.replace(/ Fund.*$/, ''), value: h.currentValue }))} />
          <Text style={[styles.sectionTitle, { marginTop: 8 }]}>Return per fund</Text>
          <BarList diverging format={(v) => v.toFixed(1) + '%'} rows={[...pf.holdings].sort((a, b) => b.gainPercent - a.gainPercent).map((h) => ({ label: h.fund.name.replace(/ Fund.*$/, ''), value: h.gainPercent, sub: inr(h.gain) }))} />
        </View>
      )}
      <Text style={styles.sectionTitle}>All ({pf.holdings.length})</Text>
      {pf.holdings.length === 0 && <MobileEmptyState title="No funds yet" description="Add a fund below to see value, score and red flags." />}
      {pf.holdings.map((h) => (
        <View key={h.id} style={styles.card}>
          <View style={styles.rowBetween}>
            <View style={{ flex: 1 }}>
              <Text style={styles.strong}>{h.fund.name}</Text>
              <Text style={styles.muted}>Score {h.fund.score} · {h.fund.category} · NAV {h.fund.nav}</Text>
            </View>
            <View style={{ alignItems: 'flex-end' }}>
              <Text style={[styles.tabular, { color: h.gain >= 0 ? colors.bullish : colors.bearish, fontWeight: '800' }]}>{inr(h.gain)}</Text>
              <Text style={[styles.tabular, { color: h.gain >= 0 ? colors.bullish : colors.bearish }]}>{h.gainPercent}%</Text>
            </View>
          </View>
          <Pressable onPress={() => void remove(h.id)} accessibilityLabel={`Remove ${h.fund.name}`}>
            <Text style={styles.link}>Remove</Text>
          </Pressable>
        </View>
      ))}
      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Add a fund</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: spacing.sm }}>
          {catalog.map((f) => (
            <Pressable key={f.schemeCode} onPress={() => setCode(f.schemeCode)} style={[styles.chip, code === f.schemeCode && styles.chipActive]}>
              <Text style={[styles.chipText, code === f.schemeCode && { color: colors.textPrimary }]}>{f.name.replace(/ Fund.*$/, '')}</Text>
            </Pressable>
          ))}
        </ScrollView>
        <TextInput style={styles.input} placeholder="Units" placeholderTextColor={colors.textMuted} keyboardType="decimal-pad" value={units} onChangeText={setUnits} />
        <TextInput style={styles.input} placeholder="Average NAV ₹" placeholderTextColor={colors.textMuted} keyboardType="decimal-pad" value={avgNav} onChangeText={setAvgNav} />
        <Pressable onPress={() => void add()} style={styles.primaryBtn}>
          <Text style={styles.primaryBtnText}>Add fund</Text>
        </Pressable>
      </View>
    </>
  );
}

function Ipos({ onError }: { onError: (m: string | null) => void }) {
  const [ipos, setIpos] = useState<IpoDto[] | null>(null);
  useEffect(() => {
    mobileApiClient.listIpos().then((r) => setIpos(r.data)).catch((e) => onError((e as Error).message));
  }, [onError]);
  if (!ipos) return <MobileLoader label="Loading IPOs..." />;
  return (
    <>
      <Text style={styles.note}>Sample IPO calendar (CURATED_MVP_FEED). Verify dates and price band with the exchange before applying.</Text>
      {ipos.some((i) => i.subscriptionTimes !== undefined) && (
        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Subscription (times)</Text>
          <BarList format={(v) => v.toFixed(1) + 'x'} rows={ipos.filter((i) => i.subscriptionTimes !== undefined).map((i) => ({ label: i.symbol, value: i.subscriptionTimes as number, sub: i.status }))} />
        </View>
      )}
      {ipos.map((i) => (
        <View key={i.id} style={styles.card}>
          <StatusBadge label={i.status === 'OPEN' ? 'Open now' : i.status === 'UPCOMING' ? 'Upcoming' : 'Closed'} tone={i.status === 'OPEN' ? 'bullish' : i.status === 'UPCOMING' ? 'warning' : 'info'} />
          <Text style={styles.tileTitle}>{i.company} · {i.segment}</Text>
          <Text style={styles.muted}>Bidding dates</Text>
          <Text style={styles.strong}>{i.openDate} → {i.closeDate}</Text>
          <Text style={styles.tabular}>Price band ₹{i.priceBandLow}–{i.priceBandHigh} · Lot {i.lotSize} · Min {inr(i.minInvestment)}</Text>
          <Text style={styles.muted}>Issue ₹{i.issueSizeCr} Cr · Listing {i.listingDate}{i.subscriptionTimes !== undefined ? ` · Subscribed ${i.subscriptionTimes}x` : ''}</Text>
        </View>
      ))}
    </>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bgPrimary },
  content: { padding: spacing.lg, gap: spacing.lg, paddingBottom: 40 },
  tabs: { flexDirection: 'row', gap: spacing.sm },
  tab: { paddingVertical: 8, paddingHorizontal: 14, borderRadius: radii.full, backgroundColor: colors.bgSurface },
  tabActive: { borderWidth: 1, borderColor: colors.brandPrimary, backgroundColor: tints.brand },
  tabText: { color: colors.textSecondary, fontWeight: '700', fontSize: 13 },
  tabTextActive: { color: colors.textPrimary },
  note: { color: colors.warning, fontSize: 12, backgroundColor: tints.warning, padding: spacing.md, borderRadius: radii.md, overflow: 'hidden' },
  sectionTitle: { color: colors.textPrimary, fontSize: 17, fontWeight: '800', letterSpacing: -0.3 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  tile: { width: '48%', padding: spacing.lg, borderRadius: radii.lg, backgroundColor: colors.bgSurface, borderWidth: 1, borderColor: colors.borderSubtle, gap: 4, minHeight: 92 },
  tier: { fontSize: 11, fontWeight: '800', letterSpacing: 1 },
  tileTitle: { color: colors.textPrimary, fontWeight: '700', fontSize: 14 },
  card: { backgroundColor: colors.bgSurface, borderRadius: radii.lg, borderWidth: 1, borderColor: colors.borderSubtle, padding: spacing.lg, gap: spacing.sm },
  row: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: colors.borderSubtle },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.md },
  twoCol: { flexDirection: 'row', gap: spacing.md },
  label: { color: colors.textSecondary, fontSize: 12, fontWeight: '800', letterSpacing: 1 },
  big: { color: colors.textPrimary, fontSize: 30, fontWeight: '900', letterSpacing: -0.8, fontVariant: ['tabular-nums'] },
  strong: { color: colors.textPrimary, fontWeight: '700' },
  muted: { color: colors.textSecondary, fontSize: 12 },
  tabular: { color: colors.textPrimary, fontVariant: ['tabular-nums'] },
  warn: { color: colors.warning, fontSize: 12, backgroundColor: tints.warning, padding: spacing.md, borderRadius: radii.md, overflow: 'hidden' },
  link: { color: colors.warning, fontWeight: '700', fontSize: 12 },
  chip: { paddingVertical: 6, paddingHorizontal: 12, borderRadius: radii.full, backgroundColor: colors.bgElevated },
  chipActive: { borderWidth: 1, borderColor: colors.brandPrimary, backgroundColor: tints.brand },
  chipText: { color: colors.textSecondary, fontSize: 12, fontWeight: '700' },
  input: { backgroundColor: colors.bgElevated, color: colors.textPrimary, borderRadius: radii.md, padding: spacing.md + 2, borderWidth: 1, borderColor: colors.borderSubtle },
  primaryBtn: { backgroundColor: colors.brandPrimary, borderRadius: radii.full, padding: spacing.md, alignItems: 'center' },
  primaryBtnText: { color: colors.textPrimary, fontWeight: '800' },
});
