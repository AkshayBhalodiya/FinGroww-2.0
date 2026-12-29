import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'expo-router';
import { View } from 'react-native';
import { SetupCategory, SetupDirection, SetupItem, SetupPerformanceReportDto, SetupStatus, TradeMode, setupRecord } from '@atp/types';
import { colors, spacing } from '@atp/ui-tokens';
import { mobileApiClient } from '../src/lib/secure-api';
import { TradePlan } from '../src/components/MobileCharts';
import { MobileEmptyState, MobileErrorBanner, MobileLoader, StatusBadge } from '../src/components/MobilePrimitives';
import {
  Button, Card, Choices, Field, ListRow, Metrics, Muted, Notice, Row2, Screen, Sheet, Strong, Toggle,
  inr, pnlColor, useAction, useSession, sourceName } from '../src/components/ui';

type Tab = 'ALL' | SetupCategory | 'SAVED' | 'CLOSED' | 'RESULTS';

const tabs: Array<{ value: Tab; label: string }> = [
  { value: 'ALL', label: 'All setups' },
  { value: SetupCategory.STOCKS, label: 'Stocks' },
  { value: SetupCategory.INDEX_OPTIONS, label: 'Index options' },
  { value: SetupCategory.STOCK_OPTIONS, label: 'Stock options' },
  { value: SetupCategory.SWING, label: 'Swing' },
  { value: SetupCategory.POSITIONAL, label: 'Positional' },
  { value: 'SAVED', label: 'Saved' },
  { value: 'CLOSED', label: 'Running & closed' },
  { value: 'RESULTS', label: 'Results & accuracy' },
];

export default function TradeDeskScreen() {
  const router = useRouter();
  const signedIn = useSession();
  const { busy, error, message, run, setError, setMessage } = useAction();
  const [tab, setTab] = useState<Tab>('ALL');
  const [setups, setSetups] = useState<SetupItem[]>([]);
  const [report, setReport] = useState<SetupPerformanceReportDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [scanning, setScanning] = useState(false);
  const [direction, setDirection] = useState<'ALL' | SetupDirection>('ALL');
  const [sortBy, setSortBy] = useState<'SCORE' | 'RR'>('SCORE');
  const [search, setSearch] = useState('');
  const [expanded, setExpanded] = useState<string | null>(null);
  const [selected, setSelected] = useState<SetupItem | null>(null);
  const [mode, setMode] = useState<TradeMode>(TradeMode.PAPER);
  const [quantity, setQuantity] = useState('10');
  const [ack, setAck] = useState(false);
  const autoScanned = useRef(false);
  const tabRef = useRef(tab);
  tabRef.current = tab;

  const load = useCallback(async () => {
    try {
      if (tab === 'RESULTS') {
        const res = await mobileApiClient.getSetupPerformance();
        if (tabRef.current === tab) setReport(res.data);
      } else {
        const res = await (tab === 'SAVED'
          ? mobileApiClient.listSavedSetups()
          : tab === 'CLOSED'
          ? mobileApiClient.listSetupHistory()
          : mobileApiClient.listSetups({ category: tab === 'ALL' ? undefined : tab }));
        if (tabRef.current === tab) setSetups(res.data);
        return res.data;
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [tab, setError]);

  const scan = useCallback(async () => {
    setScanning(true);
    await run(async () => {
      const r = (await mobileApiClient.scanLiveSetups()).data;
      await load();
      return `Tested ${r.scanned} F&O stocks: ${r.found} confirmed setups (${r.buyCount} buy, ${r.sellCount} sell${r.swingCount !== undefined ? `, ${r.swingCount} swing` : ''}).`;
    });
    setScanning(false);
  }, [load, run]);

  useEffect(() => {
    setLoading(true);
    setSetups([]);
    setError(null);
    setMessage(null);
    void load().then((data) => {
      // Same as web: with no live scanner output yet, run one scan automatically.
      if (tab === 'ALL' && signedIn && !autoScanned.current && data && !data.some((s) => s.source === 'LIVE_STRATEGY_SCANNER')) {
        autoScanned.current = true;
        void scan();
      }
    });
  }, [tab, signedIn, load, scan, setError, setMessage]);

  const record = setupRecord(setups);
  const q = search.trim().toUpperCase();
  const shown = setups
    .filter((s) => (direction === 'ALL' || s.direction === direction) && (!q || s.symbol.toUpperCase().includes(q)))
    .sort((a, b) => (sortBy === 'RR' ? b.riskReward - a.riskReward : b.score - a.score));

  function open(setup: SetupItem) {
    if (!signedIn) {
      router.push('/login');
      return;
    }
    setAck(false);
    setSelected(setup);
  }

  function apply() {
    const setup = selected;
    const qty = Number(quantity);
    if (!setup || !Number.isInteger(qty) || qty < 1) return;
    setSelected(null);
    void run(async () => {
      const r = (await mobileApiClient.applySetup(setup.id, {
        mode,
        quantity: qty,
        userAcknowledgedRisk: ack,
        idempotencyKey: `${setup.id}-mob-${Date.now()}`,
      })).data;
      return `Added ${setup.symbol} to My Trades (${r.mode}, no broker order placed).`;
    });
  }

  return (
    <Screen onRefresh={load}>
      <Row2>
        <Button flex small variant="secondary" icon="wallet-outline" label="Paper" onPress={() => router.push('/paper-trading')} />
        <Button flex small variant="secondary" icon="briefcase-outline" label="My trades" onPress={() => router.push('/my-trades' as never)} />
        <Button flex small icon="radio-outline" label={scanning ? 'Scanning...' : 'Scan live'} disabled={scanning || !signedIn} onPress={() => void scan()} />
      </Row2>
      <Choices<Tab> scroll value={tab} onChange={setTab} options={tabs} />
      {error && <MobileErrorBanner message={error} onRetry={load} />}
      {message && <Notice tone="success">{message}</Notice>}

      {tab === 'RESULTS' ? (
        loading || !report ? (
          loading ? <MobileLoader label="Evaluating setup accuracy..." /> : null
        ) : (
          <>
            <Metrics
              items={[
                { label: `${report.intradayBacktest.timeframe} win rate`, value: `${report.intradayBacktest.winRatePercent}%` },
                { label: 'Wins / losses', value: `${report.intradayBacktest.wins}W / ${report.intradayBacktest.losses}L` },
                { label: 'Open', value: String(report.intradayBacktest.open) },
                { label: 'Published win rate', value: report.overall.resolvedSignals > 0 ? `${report.overall.winRatePercent}%` : `${report.overall.totalSignals} active` },
                { label: 'Avg return', value: `${report.intradayBacktest.avgReturnPercent}%`, color: pnlColor(report.intradayBacktest.avgReturnPercent) },
              ]}
            />
            <Card title="Accuracy breakdown" subtitle={`${report.intradayBacktest.symbolsTested} F&O stocks · ${report.intradayBacktest.lookbackDays} days`}>
              {[report.intraday, report.swing, ...report.byCategory].map((b) => (
                <ListRow
                  key={b.label}
                  title={b.label}
                  subtitle={`${b.wins}W · ${b.losses}L · ${b.pending} pending · avg ${b.avgReturnPercent}%`}
                  right={<Strong>{b.winRatePercent}%</Strong>}
                />
              ))}
            </Card>
            <Card title="Recent backtest trades">
              {report.intradayBacktest.recentTrades.map((t, i) => (
                <ListRow
                  key={`${t.symbol}-${i}`}
                  title={`${t.symbol} · ${t.direction}`}
                  subtitle={`Entry ${inr(t.entryPrice)}${t.exitPrice !== undefined ? ` → ${inr(t.exitPrice)}` : ''} · ${t.outcome}`}
                  right={<Strong color={pnlColor(t.returnPercent)}>{t.returnPercent}%</Strong>}
                />
              ))}
            </Card>
          </>
        )
      ) : tab === 'CLOSED' ? (
        loading ? (
          <MobileLoader label="Loading setups..." />
        ) : setups.length === 0 ? (
          <MobileEmptyState title="Nothing here yet" description="Activated, failed, target-hit and expired setups of the last 30 days appear here." />
        ) : (
          <>
            <Card title="Track record" subtitle="Activated setups that reached the target or the stop">
              <Muted>
                {record.successPercent === null
                  ? 'Nothing has reached a target or a stop yet.'
                  : `${record.targetHit.length} of ${record.decided} reached the target (${record.successPercent}%). Charges are not counted.`}
              </Muted>
            </Card>
            {([['Running', record.running], ['Failed', record.failed], ['Target hit', record.targetHit], ['Expired', record.expired]] as const).map(
              ([title, rows]) =>
                rows.length > 0 && (
                  <Card key={title} title={`${title} (${rows.length})`}>
                    {rows.map((s) => (
                      <ListRow
                        key={s.id}
                        title={`${s.symbol} · ${s.direction}`}
                        subtitle={`${s.statusReason ?? 'Price entered the entry zone'} · Stop ${s.stopLoss} · Target ${s.targets[0]}`}
                      />
                    ))}
                  </Card>
                ),
            )}
          </>
        )
      ) : (
        <>
          <Field placeholder="Filter by symbol" value={search} onChangeText={setSearch} autoCapitalize="characters" autoCorrect={false} />
          <Row2>
            <Choices<'ALL' | SetupDirection>
              value={direction}
              onChange={setDirection}
              options={[{ value: 'ALL', label: 'All' }, { value: SetupDirection.BUY, label: 'Buy' }, { value: SetupDirection.SELL, label: 'Sell' }]}
            />
            <Button small variant="secondary" icon="swap-vertical" label={sortBy === 'SCORE' ? 'Top score' : 'Best R:R'} onPress={() => setSortBy(sortBy === 'SCORE' ? 'RR' : 'SCORE')} />
          </Row2>

          {loading ? (
            <MobileLoader label="Loading setups..." />
          ) : shown.length === 0 ? (
            <MobileEmptyState
              title={tab === 'SAVED' ? 'Nothing saved yet' : 'No active setups'}
              description={tab === 'SAVED' ? 'Tap Save on a setup to keep it here.' : 'Try another filter or run a live scan.'}
            />
          ) : (
            shown.map((s) => (
              <Card key={s.id}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.sm }}>
                  <Strong>{s.symbol}</Strong>
                  <StatusBadge label={`${s.direction} · ${s.timeframe}`} tone={s.direction === SetupDirection.BUY ? 'bullish' : 'bearish'} />
                  <Strong color={colors.info}>{s.score}/100</Strong>
                </View>
                {s.status === SetupStatus.TRIGGERED && <StatusBadge label="Activated" tone="bullish" />}
                <Muted>{s.strategyType} · Entry {s.entryZone.min}–{s.entryZone.max} · SL {s.stopLoss} · R:R {s.riskReward}:1</Muted>
                <TradePlan direction={s.direction as 'BUY' | 'SELL'} stop={s.stopLoss} entryMin={s.entryZone.min} entryMax={s.entryZone.max} targets={s.targets} />
                {expanded === s.id && (
                  <>
                    {s.rationale.map((line, i) => <Muted key={i}>• {line}</Muted>)}
                    <Muted color={colors.warning}>Invalidation: {s.invalidationCondition}</Muted>
                    {s.legs?.map((leg, i) => (
                      <Muted key={i}>
                        Leg: {leg.side} {leg.symbol}{leg.indicativePremium !== undefined ? ` @ ~${leg.indicativePremium}` : ''} · lot {leg.lotSize}
                      </Muted>
                    ))}
                  </>
                )}
                <Muted>{s.freshness} · {sourceName(s.source)}</Muted>
                <Row2>
                  <Button flex small label="Apply" disabled={busy} onPress={() => open(s)} />
                  <Button flex small variant="secondary" label={expanded === s.id ? 'Less' : 'Details'} onPress={() => setExpanded(expanded === s.id ? null : s.id)} />
                  <Button flex small variant="secondary" label="Chart" onPress={() => router.push(`/chart?symbol=${encodeURIComponent(s.symbol.split(' ')[0])}` as never)} />
                </Row2>
                <Row2>
                  <Button flex small variant="secondary" icon="bookmark-outline" label="Save" disabled={busy || !signedIn || tab === 'SAVED'} onPress={() => void run(async () => {
                    await mobileApiClient.saveSetup(s.id);
                    return `Saved ${s.symbol}.`;
                  })} />
                  <Button flex small variant="secondary" icon="close" label="Dismiss" disabled={busy || !signedIn} onPress={() => void run(async () => {
                    await mobileApiClient.dismissSetup(s.id);
                    setSetups((all) => all.filter((x) => x.id !== s.id));
                  })} />
                </Row2>
              </Card>
            ))
          )}
        </>
      )}

      <Sheet visible={selected !== null} title={`Apply ${selected?.symbol ?? ''}`} onClose={() => setSelected(null)}>
        <Muted>Paper or tracking only. No live broker order is ever placed.</Muted>
        <Choices<TradeMode> label="Mode" value={mode} onChange={setMode} options={[{ value: TradeMode.PAPER, label: 'Paper' }, { value: TradeMode.TRACKING, label: 'Tracking' }]} />
        <Field label="Quantity" value={quantity} onChangeText={setQuantity} keyboardType="number-pad" />
        <Toggle label="I understand the risk" hint="Setups can fail; the stop loss is not guaranteed." value={ack} onChange={setAck} />
        <Button label="Confirm" disabled={!ack || busy || !(Number(quantity) >= 1)} onPress={apply} />
        <Button variant="secondary" label="Cancel" onPress={() => setSelected(null)} />
      </Sheet>
    </Screen>
  );
}
