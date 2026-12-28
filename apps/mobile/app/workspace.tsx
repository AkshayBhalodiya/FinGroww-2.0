import { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  BacktestResultDto,
  BacktestTradeDto,
  CoachWeeklyReviewDto,
  JournalEntryItem,
  JournalSummary,
  LogicalOperator,
  MarketEventDto,
  NewsArticleDto,
  PortfolioDto,
  PortfolioHealthDto,
  ReplaySessionDto,
  ScannerCondition,
  ScannerDefinitionDto,
  ScannerRunDto,
  SetupDirection,
  StressScenarioDto,
  StressScenarioResultDto,
  UserGoalDto,
  WatchlistDto,
} from '@atp/types';
import { colors, radii, spacing, tints } from '@atp/ui-tokens';
import { getAccessToken, mobileApiClient } from '../src/lib/secure-api';
import { BarList, SplitBar } from '../src/components/MobileCharts';
import { MobileEmptyState, MobileErrorBanner, MobileLoader, StatusBadge } from '../src/components/MobilePrimitives';
import { Toggle, sourceName } from '../src/components/ui';

type Section = 'watchlists' | 'portfolio' | 'journal' | 'news' | 'scanners' | 'backtest' | 'replay' | 'coach';

const sections: Array<{ id: Section; label: string }> = [
  { id: 'watchlists', label: 'Watchlists' },
  { id: 'portfolio', label: 'Portfolio' },
  { id: 'journal', label: 'Journal' },
  { id: 'news', label: 'News' },
  { id: 'scanners', label: 'Scanners' },
  { id: 'backtest', label: 'Backtest' },
  { id: 'replay', label: 'Replay' },
  { id: 'coach', label: 'AI Coach' },
];

const scannerFields: Array<{ value: ScannerCondition['field']; label: string }> = [
  { value: 'lastPrice', label: 'Price' },
  { value: 'changePercent', label: 'Change %' },
  { value: 'rsi14', label: 'RSI 14' },
  { value: 'volumeRatio', label: 'Volume ratio' },
];
const scannerOperators: Array<{ value: ScannerCondition['op']; label: string }> = [
  { value: 'GT', label: '>' },
  { value: 'GTE', label: '≥' },
  { value: 'LT', label: '<' },
  { value: 'LTE', label: '≤' },
];

export default function WorkspaceScreen() {
  const router = useRouter();
  const [section, setSection] = useState<Section>('watchlists');
  const params = useLocalSearchParams<{ section?: string }>();
  useEffect(() => {
    if (sections.some((s) => s.id === params.section)) setSection(params.section as Section);
  }, [params.section]);
  const [signedIn, setSignedIn] = useState(false);
  const activePortfolioIdRef = useRef('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [watchlists, setWatchlists] = useState<WatchlistDto[]>([]);
  const [watchlistName, setWatchlistName] = useState('');
  const [watchlistSymbol, setWatchlistSymbol] = useState('');

  const [portfolios, setPortfolios] = useState<PortfolioDto[]>([]);
  const [portfolioName, setPortfolioName] = useState('');
  const [activePortfolioId, setActivePortfolioId] = useState('');
  const [portfolioHealth, setPortfolioHealth] = useState<PortfolioHealthDto | null>(null);
  const [scenarios, setScenarios] = useState<StressScenarioDto[]>([]);
  const [stressResult, setStressResult] = useState<StressScenarioResultDto | null>(null);
  const [holdingSymbol, setHoldingSymbol] = useState('');
  const [holdingSector, setHoldingSector] = useState('');
  const [holdingQuantity, setHoldingQuantity] = useState('');
  const [holdingCost, setHoldingCost] = useState('');
  const [holdingPrice, setHoldingPrice] = useState('');

  const [journalEntries, setJournalEntries] = useState<JournalEntryItem[]>([]);
  const [journalSummary, setJournalSummary] = useState<JournalSummary | null>(null);
  const [journalSymbol, setJournalSymbol] = useState('');
  const [journalDirection, setJournalDirection] = useState<SetupDirection>(SetupDirection.BUY);
  const [journalEntryPrice, setJournalEntryPrice] = useState('');
  const [journalExitPrice, setJournalExitPrice] = useState('');
  const [journalQuantity, setJournalQuantity] = useState('1');
  const [journalNotes, setJournalNotes] = useState('');
  const [journalCharges, setJournalCharges] = useState('');
  const [journalStrategy, setJournalStrategy] = useState('');
  const [journalEmotion, setJournalEmotion] = useState('');
  const [journalMistake, setJournalMistake] = useState('');

  const [news, setNews] = useState<NewsArticleDto[]>([]);
  const [events, setEvents] = useState<MarketEventDto[]>([]);

  const [scanners, setScanners] = useState<ScannerDefinitionDto[]>([]);
  const [scannerName, setScannerName] = useState('');
  const [scannerLogic, setScannerLogic] = useState<LogicalOperator>(LogicalOperator.AND);
  const [scannerConditions, setScannerConditions] = useState<ScannerCondition[]>([]);
  const [scannerField, setScannerField] = useState<ScannerCondition['field']>('rsi14');
  const [scannerConditionOp, setScannerConditionOp] = useState<ScannerCondition['op']>('GTE');
  const [scannerValue, setScannerValue] = useState('');
  const [scannerRun, setScannerRun] = useState<ScannerRunDto | null>(null);

  const [backtestStrategy, setBacktestStrategy] = useState('');
  const [backtestSymbol, setBacktestSymbol] = useState('');
  const [backtestTimeframe, setBacktestTimeframe] = useState('15m');
  const [backtestCost, setBacktestCost] = useState('40');
  const [backtestResult, setBacktestResult] = useState<BacktestResultDto | null>(null);
  const [backtestTrades, setBacktestTrades] = useState<BacktestTradeDto[]>([]);

  const [replaySymbol, setReplaySymbol] = useState('');
  const [replayTimeframe, setReplayTimeframe] = useState('15m');
  const [replaySession, setReplaySession] = useState<ReplaySessionDto | null>(null);
  const [replayWorking, setReplayWorking] = useState(false);

  const [coachReview, setCoachReview] = useState<CoachWeeklyReviewDto | null>(null);
  const [coachInsights, setCoachInsights] = useState<string[]>([]);
  const [coachGoals, setCoachGoals] = useState<UserGoalDto[]>([]);
  const [goalTitle, setGoalTitle] = useState('');
  const [goalMetric, setGoalMetric] = useState('');

  const loadPortfolioDetails = useCallback(async (portfolioId: string) => {
    const [health, availableScenarios] = await Promise.all([
      mobileApiClient.getPortfolioHealth(portfolioId),
      mobileApiClient.listStressScenarios(portfolioId),
    ]);
    setPortfolioHealth(health.data);
    setScenarios(availableScenarios.data);
    setStressResult(null);
  }, []);

  const loadSection = useCallback(async (hasSession: boolean) => {
    if (!hasSession) return;
    if (section === 'watchlists') {
      const result = await mobileApiClient.listWatchlists();
      setWatchlists(result.data);
    } else if (section === 'portfolio') {
      const result = await mobileApiClient.listPortfolios();
      setPortfolios(result.data);
      const selected = result.data.find((portfolio) => portfolio.id === activePortfolioIdRef.current) ?? result.data[0];
      activePortfolioIdRef.current = selected?.id ?? '';
      setActivePortfolioId(selected?.id ?? '');
      if (selected) await loadPortfolioDetails(selected.id);
      else {
        setPortfolioHealth(null);
        setScenarios([]);
        setStressResult(null);
      }
    } else if (section === 'journal') {
      const [entries, summary] = await Promise.all([
        mobileApiClient.listJournalEntries(),
        mobileApiClient.getJournalSummary(),
      ]);
      setJournalEntries(entries.data);
      setJournalSummary(summary.data);
    } else if (section === 'news') {
      const [articles, marketEvents] = await Promise.all([
        mobileApiClient.listNews(),
        mobileApiClient.listEvents(),
      ]);
      setNews(articles.data);
      setEvents(marketEvents.data);
    } else if (section === 'scanners') {
      const result = await mobileApiClient.listScanners();
      setScanners(result.data);
    } else if (section === 'coach') {
      const [review, insights] = await Promise.all([
        mobileApiClient.getCoachWeeklyReview(),
        mobileApiClient.getCoachInsights(),
      ]);
      setCoachReview(review.data);
      setCoachGoals(insights.data.goals);
      setCoachInsights(insights.data.insights);
    }
  }, [loadPortfolioDetails, section]);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      async function loadForCurrentSession() {
        setError(null);
        try {
          const token = await getAccessToken();
          if (!active) return;
          setSignedIn(Boolean(token));
          if (!token) {
            setLoading(false);
            return;
          }
          setLoading(true);
          await loadSection(true);
        } catch (err) {
          if (active) setError((err as Error).message);
        } finally {
          if (active) setLoading(false);
        }
      }
      void loadForCurrentSession();
      return () => {
        active = false;
      };
    }, [loadSection]),
  );

  useEffect(() => {
    if (!replaySession || replaySession.state !== 'PLAYING') return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const stepForward = async () => {
      try {
        const result = await mobileApiClient.controlReplay(replaySession.id, 'STEP');
        if (!active) return;
        setReplaySession(result.data);
        if (result.data.state === 'PLAYING') {
          timer = setTimeout(() => void stepForward(), 900);
        }
      } catch (err) {
        if (active) {
          setError((err as Error).message);
          setReplaySession((current) => current ? { ...current, state: 'PAUSED' } : current);
        }
      }
    };
    timer = setTimeout(() => void stepForward(), 900);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [replaySession?.id, replaySession?.state]);

  async function onRefresh() {
    setRefreshing(true);
    setError(null);
    try {
      await loadSection(signedIn);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setRefreshing(false);
    }
  }

  async function runAction(action: () => Promise<void>) {
    setWorking(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setWorking(false);
    }
  }

  async function onCreateWatchlist() {
    if (!watchlistName.trim()) {
      setError('Enter a name for your watchlist.');
      return;
    }
    await runAction(async () => {
      const result = await mobileApiClient.createWatchlist(watchlistName.trim());
      setWatchlists((current) => [result.data, ...current]);
      setWatchlistName('');
    });
  }

  async function onAddWatchlistSymbol(watchlistId: string) {
    if (!watchlistSymbol.trim()) {
      setError('Enter a symbol to add.');
      return;
    }
    await runAction(async () => {
      const result = await mobileApiClient.addWatchlistItem(watchlistId, { symbol: watchlistSymbol.trim() });
      setWatchlists((current) => current.map((list) => list.id === result.data.id ? result.data : list));
      setWatchlistSymbol('');
    });
  }

  async function onRemoveWatchlistSymbol(watchlistId: string, itemId: string) {
    await runAction(async () => {
      const result = await mobileApiClient.removeWatchlistItem(watchlistId, itemId);
      setWatchlists((current) => current.map((list) => list.id === result.data.id ? result.data : list));
    });
  }

  async function onCreatePortfolio() {
    if (!portfolioName.trim()) {
      setError('Enter a name for your portfolio.');
      return;
    }
    await runAction(async () => {
      const result = await mobileApiClient.createPortfolio(portfolioName.trim());
      setPortfolios((current) => [result.data, ...current]);
      setPortfolioName('');
      activePortfolioIdRef.current = result.data.id;
      setActivePortfolioId(result.data.id);
      await loadPortfolioDetails(result.data.id);
    });
  }

  async function onAddHolding() {
    const parsedQuantity = Number(holdingQuantity);
    const averageCost = Number(holdingCost);
    const currentPrice = Number(holdingPrice);
    if (!activePortfolioId || !holdingSymbol.trim() || !holdingSector.trim() ||
      !Number.isInteger(parsedQuantity) || parsedQuantity < 1 ||
      !Number.isFinite(averageCost) || averageCost < 0.05 ||
      !Number.isFinite(currentPrice) || currentPrice < 0.05) {
      setError('Enter a symbol, sector, whole-number quantity, and valid average/current prices.');
      return;
    }
    await runAction(async () => {
      const result = await mobileApiClient.addHolding(activePortfolioId, {
        symbol: holdingSymbol.trim().toUpperCase(),
        sector: holdingSector.trim().toUpperCase(),
        quantity: parsedQuantity,
        averageCost,
        currentPrice,
      });
      setPortfolios((current) => current.map((portfolio) => portfolio.id === result.data.id ? result.data : portfolio));
      setHoldingSymbol('');
      setHoldingSector('');
      setHoldingQuantity('');
      setHoldingCost('');
      setHoldingPrice('');
      await loadPortfolioDetails(activePortfolioId);
    });
  }

  async function onRunStressTest(scenarioCode: string) {
    if (!activePortfolioId) return;
    await runAction(async () => {
      const result = await mobileApiClient.runStressTest(activePortfolioId, { scenarioCode });
      setStressResult(result.data);
    });
  }

  async function onCreateJournalEntry() {
    const entryPrice = Number(journalEntryPrice);
    const exitPrice = journalExitPrice.trim() ? Number(journalExitPrice) : undefined;
    const quantity = Number(journalQuantity);
    if (!journalSymbol.trim() || !Number.isFinite(entryPrice) || entryPrice < 0.05 ||
      (exitPrice !== undefined && (!Number.isFinite(exitPrice) || exitPrice < 0.05)) ||
      !Number.isInteger(quantity) || quantity < 1) {
      setError('Enter a symbol, valid entry/exit prices, and a whole-number quantity.');
      return;
    }

    await runAction(async () => {
      await mobileApiClient.createJournalEntry({
        symbol: journalSymbol.trim().toUpperCase(),
        direction: journalDirection,
        entryPrice,
        exitPrice,
        quantity,
        notes: journalNotes.trim() || undefined,
        charges: Number(journalCharges) > 0 ? Number(journalCharges) : undefined,
        strategyTag: journalStrategy.trim() || undefined,
        emotionTag: journalEmotion.trim() || undefined,
        mistakeTag: journalMistake.trim() || undefined,
      });
      setJournalCharges('');
      setJournalStrategy('');
      setJournalEmotion('');
      setJournalMistake('');
      setJournalSymbol('');
      setJournalEntryPrice('');
      setJournalExitPrice('');
      setJournalQuantity('1');
      setJournalNotes('');
      const [entries, summary] = await Promise.all([
        mobileApiClient.listJournalEntries(),
        mobileApiClient.getJournalSummary(),
      ]);
      setJournalEntries(entries.data);
      setJournalSummary(summary.data);
    });
  }

  function onAddScannerCondition() {
    const value = Number(scannerValue);
    if (!scannerValue.trim() || !Number.isFinite(value)) {
      setError('Enter a numeric value for the scanner condition.');
      return;
    }
    setScannerConditions((current) => [...current, { field: scannerField, op: scannerConditionOp, value }]);
    setScannerValue('');
    setError(null);
  }

  async function onCreateScanner() {
    if (!scannerName.trim() || scannerConditions.length === 0) {
      setError('Enter a scanner name and add at least one rule.');
      return;
    }
    await runAction(async () => {
      const result = await mobileApiClient.createScanner({
        name: scannerName.trim(),
        operator: scannerLogic,
        conditions: scannerConditions,
      });
      setScanners((current) => [result.data, ...current]);
      setScannerName('');
      setScannerConditions([]);
    });
  }

  async function onScannerAlert(scannerId: string, enabled: boolean) {
    await runAction(async () => {
      const result = await mobileApiClient.setScannerAlert(scannerId, enabled);
      setScanners((current) => current.map((item) => (item.id === scannerId ? result.data : item)));
    });
  }

  async function onRunScanner(scannerId: string) {
    await runAction(async () => {
      const result = await mobileApiClient.runScanner(scannerId);
      setScannerRun(result.data);
    });
  }

  async function onRunBacktest() {
    const transactionCostPerTrade = Number(backtestCost);
    if (!backtestStrategy.trim() || !backtestSymbol.trim() ||
      !Number.isFinite(transactionCostPerTrade) || transactionCostPerTrade < 0) {
      setError('Enter a strategy, symbol, and valid transaction cost.');
      return;
    }
    await runAction(async () => {
      const result = await mobileApiClient.runBacktest({
        strategyName: backtestStrategy.trim(),
        symbol: backtestSymbol.trim().toUpperCase(),
        timeframe: backtestTimeframe,
        transactionCostPerTrade,
      });
      const trades = await mobileApiClient.getBacktestTrades(result.data.id);
      setBacktestResult(result.data);
      setBacktestTrades(trades.data);
    });
  }

  async function onStartReplay() {
    if (!replaySymbol.trim()) {
      setError('Enter a symbol for the replay session.');
      return;
    }
    await runAction(async () => {
      const result = await mobileApiClient.createReplaySession(replaySymbol.trim().toUpperCase(), replayTimeframe);
      setReplaySession(result.data);
    });
  }

  async function onReplayControl(action: 'PLAY' | 'PAUSE' | 'STEP' | 'SEEK', seekIndex?: number) {
    if (!replaySession) return;
    setReplayWorking(true);
    setError(null);
    try {
      const result = await mobileApiClient.controlReplay(replaySession.id, action, seekIndex);
      setReplaySession(result.data);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setReplayWorking(false);
    }
  }

  async function onCreateCoachGoal() {
    if (goalTitle.trim().length < 2 || goalMetric.trim().length < 2) {
      setError('Enter a goal and a measurable target.');
      return;
    }
    await runAction(async () => {
      const result = await mobileApiClient.createCoachGoal(goalTitle.trim(), goalMetric.trim());
      setCoachGoals((current) => [result.data, ...current]);
      setGoalTitle('');
      setGoalMetric('');
    });
  }

  return (
    <View style={styles.root}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.sectionScroll} contentContainerStyle={styles.sectionRow}>
        {sections.map((item) => (
          <Pressable key={item.id} onPress={() => setSection(item.id)} style={[styles.sectionChip, section === item.id && styles.sectionChipActive]}>
            <Text style={[styles.sectionChipText, section === item.id && styles.sectionChipTextActive]}>{item.label}</Text>
          </Pressable>
        ))}
      </ScrollView>

      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.brandPrimary} />}
      >
        {error && <MobileErrorBanner message={error} />}
        {loading ? (
          <MobileLoader label={`Loading ${sections.find((item) => item.id === section)?.label.toLowerCase()}...`} />
        ) : !signedIn ? (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Sign in to use your workspace</Text>
            <Text style={styles.secondary}>Research tools, watchlists, portfolios, news, and journal entries require your account.</Text>
            <Pressable onPress={() => router.push('/login')} style={styles.primaryButton}>
              <Text style={styles.primaryButtonText}>Go to sign in</Text>
            </Pressable>
          </View>
        ) : (
          <>
            {section === 'watchlists' && (
              <>
                <View style={styles.card}>
                  <Text style={styles.cardTitle}>Create a watchlist</Text>
                  <TextInput value={watchlistName} onChangeText={setWatchlistName} placeholder="Watchlist name" placeholderTextColor={colors.textMuted} style={styles.input} />
                  <Pressable disabled={working} onPress={onCreateWatchlist} style={[styles.primaryButton, working && styles.disabled]}>
                    <Text style={styles.primaryButtonText}>{working ? 'Saving...' : 'Create watchlist'}</Text>
                  </Pressable>
                </View>
                {watchlists.length === 0 ? (
                  <MobileEmptyState title="No watchlists yet" description="Create one to keep your research organized." />
                ) : watchlists.map((list) => (
                  <View key={list.id} style={styles.card}>
                    <Text style={styles.cardTitle}>{list.name}</Text>
                    <View style={styles.inputRow}>
                      <TextInput value={watchlistSymbol} onChangeText={setWatchlistSymbol} autoCapitalize="characters" placeholder="Add symbol" placeholderTextColor={colors.textMuted} style={[styles.input, styles.flexInput]} />
                      <Pressable disabled={working} onPress={() => void onAddWatchlistSymbol(list.id)} style={styles.smallButton}>
                        <Text style={styles.smallButtonText}>Add</Text>
                      </Pressable>
                    </View>
                    {list.items.length === 0 ? (
                      <Text style={styles.secondary}>No symbols in this list yet.</Text>
                    ) : list.items.map((item) => (
                      <View key={item.id} style={styles.listRow}>
                        <Pressable accessibilityRole="link" onPress={() => router.push(`/chart?symbol=${encodeURIComponent(item.symbol)}` as never)}>
                          <Text style={styles.primaryText}>{item.symbol} ›</Text>
                        </Pressable>
                        <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${item.symbol}`} onPress={() => void onRemoveWatchlistSymbol(list.id, item.id)}>
                          <Text style={styles.dangerText}>Remove</Text>
                        </Pressable>
                      </View>
                    ))}
                  </View>
                ))}
              </>
            )}

            {section === 'portfolio' && (
              <>
                <View style={styles.card}>
                  <Text style={styles.cardTitle}>Create a portfolio</Text>
                  <TextInput value={portfolioName} onChangeText={setPortfolioName} placeholder="Portfolio name" placeholderTextColor={colors.textMuted} style={styles.input} />
                  <Pressable disabled={working} onPress={onCreatePortfolio} style={[styles.primaryButton, working && styles.disabled]}>
                    <Text style={styles.primaryButtonText}>Create portfolio</Text>
                  </Pressable>
                </View>
                {portfolios.length === 0 ? (
                  <MobileEmptyState title="No portfolios yet" description="Create a portfolio before adding holdings." />
                ) : (
                  <>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.accountRow}>
                      {portfolios.map((portfolio) => (
                        <Pressable key={portfolio.id} onPress={() => {
                          activePortfolioIdRef.current = portfolio.id;
                          setActivePortfolioId(portfolio.id);
                          loadPortfolioDetails(portfolio.id).catch((err) => setError((err as Error).message));
                        }} style={[styles.sectionChip, portfolio.id === activePortfolioId && styles.sectionChipActive]}>
                          <Text style={[styles.sectionChipText, portfolio.id === activePortfolioId && styles.sectionChipTextActive]}>{portfolio.name}</Text>
                        </Pressable>
                      ))}
                    </ScrollView>
                    {portfolios.filter((portfolio) => portfolio.id === activePortfolioId).map((portfolio) => (
                      <View key={portfolio.id} style={styles.card}>
                        <Text style={styles.cardTitle}>{portfolio.name}</Text>
                        <Text style={styles.secondary}>Prices are entered manually and are not automatically updated from a live feed.</Text>
                        <View style={styles.metrics}>
                          <Metric label="PORTFOLIO VALUE" value={`₹${portfolio.totalValue.toLocaleString('en-IN')}`} />
                          <Metric label="UNREALIZED P&L" value={`₹${portfolio.totalUnrealizedPnl.toLocaleString('en-IN')}`} />
                        </View>
                        {portfolio.holdings.length === 0 ? (
                          <Text style={styles.secondary}>No holdings yet. Add the positions you want to review below.</Text>
                        ) : portfolio.holdings.map((holding) => (
                          <View key={holding.symbol} style={styles.listRow}>
                            <Text style={styles.primaryText}>{holding.symbol} · {holding.quantity}</Text>
                            <Text style={styles.secondary}>₹{holding.currentPrice.toLocaleString('en-IN')} · P&L ₹{holding.unrealizedPnl.toLocaleString('en-IN')}</Text>
                          </View>
                        ))}
                      </View>
                    ))}
                    <View style={styles.card}>
                      <Text style={styles.cardTitle}>Add a holding</Text>
                      <TextInput value={holdingSymbol} onChangeText={setHoldingSymbol} autoCapitalize="characters" placeholder="Symbol" placeholderTextColor={colors.textMuted} style={styles.input} />
                      <TextInput value={holdingSector} onChangeText={setHoldingSector} placeholder="Sector (e.g. BANKING)" placeholderTextColor={colors.textMuted} style={styles.input} />
                      <View style={styles.inputRow}>
                        <TextInput value={holdingQuantity} onChangeText={setHoldingQuantity} keyboardType="number-pad" placeholder="Quantity" placeholderTextColor={colors.textMuted} style={[styles.input, styles.halfInput]} />
                        <TextInput value={holdingCost} onChangeText={setHoldingCost} keyboardType="decimal-pad" placeholder="Avg cost ₹" placeholderTextColor={colors.textMuted} style={[styles.input, styles.halfInput]} />
                      </View>
                      <TextInput value={holdingPrice} onChangeText={setHoldingPrice} keyboardType="decimal-pad" placeholder="Current price ₹" placeholderTextColor={colors.textMuted} style={styles.input} />
                      <Pressable disabled={working} onPress={onAddHolding} style={[styles.primaryButton, working && styles.disabled]}>
                        <Text style={styles.primaryButtonText}>Add holding</Text>
                      </Pressable>
                    </View>
                    {portfolioHealth && (
                      <View style={styles.card}>
                        <Text style={styles.cardTitle}>Portfolio health</Text>
                        <View style={styles.healthHeader}>
                          <Text style={styles.healthScore}>{portfolioHealth.diversificationScore}/100</Text>
                          <Text style={styles.secondary}>Diversification score</Text>
                        </View>
                        <Text style={styles.secondary}>Largest holding: {portfolioHealth.topHoldingWeightPercent}%</Text>
                        {portfolioHealth.warnings.map((warning, index) => <Text key={index} style={styles.warningText}>{warning}</Text>)}
                        {scenarios.length > 0 && (
                          <View style={styles.scenarioList}>
                            <Text style={styles.sectionTitle}>Stress scenarios</Text>
                            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.accountRow}>
                              {scenarios.map((scenario) => (
                                <Pressable key={scenario.code} onPress={() => void onRunStressTest(scenario.code)} style={styles.sectionChip}>
                                  <Text style={styles.sectionChipText}>{scenario.name}</Text>
                                </Pressable>
                              ))}
                            </ScrollView>
                          </View>
                        )}
                        {stressResult && (
                          <View style={styles.stressResult}>
                            <Text style={styles.primaryText}>{stressResult.scenario}</Text>
                            <Text style={styles.secondary}>Projected value ₹{stressResult.projectedValue.toLocaleString('en-IN')} · impact {stressResult.projectedImpactPercent}%</Text>
                          </View>
                        )}
                      </View>
                    )}
                  </>
                )}
              </>
            )}

            {section === 'journal' && (
              <>
                {journalSummary && (
                  <View style={styles.metrics}>
                    <Metric label="TRADES" value={String(journalSummary.totalEntries)} />
                    <Metric label="WIN RATE" value={`${journalSummary.winRatePercent}%`} />
                    <Metric label="NET P&L" value={`₹${journalSummary.totalNetPnl.toLocaleString('en-IN')}`} />
                  </View>
                )}
                <View style={styles.card}>
                  <Text style={styles.cardTitle}>Log a trade</Text>
                  <TextInput value={journalSymbol} onChangeText={setJournalSymbol} autoCapitalize="characters" placeholder="Symbol" placeholderTextColor={colors.textMuted} style={styles.input} />
                  <View style={styles.inputRow}>
                    {([SetupDirection.BUY, SetupDirection.SELL] as const).map((direction) => (
                      <Pressable key={direction} onPress={() => setJournalDirection(direction)} style={[styles.sectionChip, styles.flexInput, journalDirection === direction && styles.sectionChipActive]}>
                        <Text style={[styles.sectionChipText, journalDirection === direction && styles.sectionChipTextActive]}>{direction}</Text>
                      </Pressable>
                    ))}
                  </View>
                  <View style={styles.inputRow}>
                    <TextInput value={journalEntryPrice} onChangeText={setJournalEntryPrice} keyboardType="decimal-pad" placeholder="Entry ₹" placeholderTextColor={colors.textMuted} style={[styles.input, styles.halfInput]} />
                    <TextInput value={journalExitPrice} onChangeText={setJournalExitPrice} keyboardType="decimal-pad" placeholder="Exit ₹ (optional)" placeholderTextColor={colors.textMuted} style={[styles.input, styles.halfInput]} />
                  </View>
                  <TextInput value={journalQuantity} onChangeText={setJournalQuantity} keyboardType="number-pad" placeholder="Quantity" placeholderTextColor={colors.textMuted} style={styles.input} />
                  <View style={styles.inputRow}>
                    <TextInput value={journalCharges} onChangeText={setJournalCharges} keyboardType="decimal-pad" placeholder="Charges ₹" placeholderTextColor={colors.textMuted} style={[styles.input, styles.halfInput]} />
                    <TextInput value={journalStrategy} onChangeText={setJournalStrategy} placeholder="Strategy tag" placeholderTextColor={colors.textMuted} style={[styles.input, styles.halfInput]} />
                  </View>
                  <View style={styles.inputRow}>
                    <TextInput value={journalEmotion} onChangeText={setJournalEmotion} placeholder="Emotion tag" placeholderTextColor={colors.textMuted} style={[styles.input, styles.halfInput]} />
                    <TextInput value={journalMistake} onChangeText={setJournalMistake} placeholder="Mistake tag" placeholderTextColor={colors.textMuted} style={[styles.input, styles.halfInput]} />
                  </View>
                  <TextInput value={journalNotes} onChangeText={setJournalNotes} placeholder="Notes (optional)" placeholderTextColor={colors.textMuted} multiline style={[styles.input, styles.notesInput]} />
                  <Pressable disabled={working} onPress={onCreateJournalEntry} style={[styles.primaryButton, working && styles.disabled]}>
                    <Text style={styles.primaryButtonText}>Save journal entry</Text>
                  </Pressable>
                </View>
                {journalEntries.some((e) => e.netPnl !== undefined) && (
                  <View style={{ gap: 12 }}>
                    {journalSummary && (
                      <SplitBar parts={[{ label: 'Wins', value: journalSummary.wins, color: colors.bullish }, { label: 'Losses', value: journalSummary.losses, color: colors.bearish }]} />
                    )}
                    <BarList
                      diverging
                      format={(v) => (v >= 0 ? '+' : '−') + '₹' + Math.abs(Math.round(v)).toLocaleString('en-IN')}
                      rows={journalEntries.filter((e) => e.netPnl !== undefined).slice(0, 10).map((e) => ({ label: e.symbol, value: e.netPnl as number, sub: e.direction }))}
                    />
                    <Text style={styles.sectionTitle}>Net P&L by strategy tag</Text>
                    <BarList
                      diverging
                      format={(v) => (v >= 0 ? '+' : '−') + '₹' + Math.abs(Math.round(v)).toLocaleString('en-IN')}
                      rows={Object.entries(
                        journalEntries.reduce<Record<string, number>>((acc, e) => {
                          if (e.netPnl !== undefined) acc[e.strategyTag || 'Untagged'] = (acc[e.strategyTag || 'Untagged'] ?? 0) + e.netPnl;
                          return acc;
                        }, {}),
                      ).map(([label, value]) => ({ label, value }))}
                    />
                  </View>
                )}
                {journalEntries.length === 0 ? (
                  <MobileEmptyState title="Your journal is empty" description="Record a trade to review your decisions and results." />
                ) : journalEntries.map((entry) => (
                  <View key={entry.id} style={styles.listRow}>
                    <View>
                      <Text style={styles.primaryText}>{entry.symbol} · {entry.direction}</Text>
                      <Text style={styles.secondary}>Entry ₹{entry.entryPrice.toLocaleString('en-IN')} · Exit {entry.exitPrice?.toLocaleString('en-IN') ?? 'open'} · Qty {entry.quantity}</Text>
                    </View>
                    <Text style={[styles.primaryText, { color: (entry.netPnl ?? 0) >= 0 ? colors.bullish : colors.bearish }]}>
                      {entry.netPnl === undefined ? 'OPEN' : `₹${entry.netPnl.toLocaleString('en-IN')}`}
                    </Text>
                  </View>
                ))}
              </>
            )}

            {section === 'news' && (
              <>
                <View style={styles.notice}>
                  <Text style={styles.noticeTitle}>Curated data only</Text>
                  <Text style={styles.secondary}>News and events currently come from curated MVP content, not a live news wire.</Text>
                </View>
                <View style={styles.card}>
                  <Text style={styles.cardTitle}>Market news</Text>
                  {news.length === 0 ? (
                    <MobileEmptyState title="No news available" description="The configured news feed has no articles right now." />
                  ) : news.map((article) => (
                    <View key={article.id} style={styles.newsItem}>
                      <View style={styles.newsHeading}>
                        <Text style={[styles.primaryText, styles.flexInput]}>{article.title}</Text>
                        <StatusBadge
                          label={article.sentiment}
                          tone={article.sentiment === 'POSITIVE' ? 'bullish' : article.sentiment === 'NEGATIVE' ? 'bearish' : 'info'}
                        />
                      </View>
                      <Text style={styles.secondary}>{article.summary}</Text>
                      <Text style={styles.newsSource}>{article.source} · {article.instrumentTags.join(', ') || 'Market'}</Text>
                    </View>
                  ))}
                </View>
                <View style={styles.card}>
                  <Text style={styles.cardTitle}>Market events</Text>
                  {events.length === 0 ? (
                    <MobileEmptyState title="No upcoming events" description="Calendar events will appear here when available." />
                  ) : events.map((event) => (
                    <View key={event.id} style={styles.listRow}>
                      <View style={styles.flexInput}>
                        <Text style={styles.primaryText}>{event.title}</Text>
                        <Text style={styles.secondary}>{event.eventType}</Text>
                      </View>
                      <Text style={styles.secondary}>{new Date(event.scheduledAt).toLocaleDateString()}</Text>
                    </View>
                  ))}
                </View>
                <View style={styles.card}>
                  <Text style={styles.cardTitle}>IPOs & mutual funds</Text>
                  <Text style={styles.secondary}>Sample IPO calendar and fund scores are in the Invest tab; they are not live exchange or AMFI data.</Text>
                </View>
              </>
            )}

            {section === 'scanners' && (
              <>
                <View style={styles.notice}>
                  <Text style={styles.noticeTitle}>Feed transparency</Text>
                  <Text style={styles.secondary}>Scanner results currently come from the configured curated MVP snapshot, not a live exchange feed. Each run shows its source and freshness.</Text>
                </View>
                <View style={styles.card}>
                  <Text style={styles.cardTitle}>Build a scanner</Text>
                  <TextInput value={scannerName} onChangeText={setScannerName} placeholder="Scanner name" placeholderTextColor={colors.textMuted} style={styles.input} />
                  <Text style={styles.sectionTitle}>Rule field</Text>
                  <View style={styles.choiceRow}>
                    {scannerFields.map((field) => (
                      <ChoiceChip key={field.value} label={field.label} selected={scannerField === field.value} onPress={() => setScannerField(field.value)} />
                    ))}
                  </View>
                  <Text style={styles.sectionTitle}>Comparison</Text>
                  <View style={styles.choiceRow}>
                    {scannerOperators.map((operator) => (
                      <ChoiceChip key={operator.value} label={operator.label} selected={scannerConditionOp === operator.value} onPress={() => setScannerConditionOp(operator.value)} />
                    ))}
                  </View>
                  <View style={styles.inputRow}>
                    <TextInput value={scannerValue} onChangeText={setScannerValue} keyboardType="decimal-pad" placeholder="Threshold" placeholderTextColor={colors.textMuted} style={[styles.input, styles.flexInput]} />
                    <Pressable disabled={working} onPress={onAddScannerCondition} style={styles.smallButton}>
                      <Text style={styles.smallButtonText}>Add rule</Text>
                    </Pressable>
                  </View>
                  {scannerConditions.map((condition, index) => (
                    <View key={`${condition.field}-${condition.op}-${index}`} style={styles.listRow}>
                      <Text style={styles.primaryText}>
                        {scannerFields.find((field) => field.value === condition.field)?.label} {scannerOperators.find((op) => op.value === condition.op)?.label} {condition.value}
                      </Text>
                      <Pressable onPress={() => setScannerConditions((current) => current.filter((_, itemIndex) => itemIndex !== index))}>
                        <Text style={styles.dangerText}>Remove</Text>
                      </Pressable>
                    </View>
                  ))}
                  <Text style={styles.sectionTitle}>Combine rules</Text>
                  <View style={styles.choiceRow}>
                    {([LogicalOperator.AND, LogicalOperator.OR] as const).map((operator) => (
                      <ChoiceChip key={operator} label={operator} selected={scannerLogic === operator} onPress={() => setScannerLogic(operator)} />
                    ))}
                  </View>
                  <Pressable disabled={working} onPress={onCreateScanner} style={[styles.primaryButton, working && styles.disabled]}>
                    <Text style={styles.primaryButtonText}>Save scanner</Text>
                  </Pressable>
                </View>
                {scanners.length === 0 ? (
                  <MobileEmptyState title="No saved scanners" description="Create a rule set above to save your first scanner." />
                ) : scanners.map((scanner) => (
                  <View key={scanner.id} style={styles.card}>
                    <View style={styles.newsHeading}>
                      <View style={styles.flexInput}>
                        <Text style={styles.cardTitle}>{scanner.name}</Text>
                        <Text style={styles.secondary}>{scanner.conditions.length} rule(s) · {scanner.operator} · {scanner.universe}</Text>
                      </View>
                      <Pressable disabled={working} onPress={() => void onRunScanner(scanner.id)} style={styles.smallButton}>
                        <Text style={styles.smallButtonText}>Run</Text>
                      </Pressable>
                    </View>
                    {scanner.conditions.map((condition, index) => (
                      <Text key={index} style={styles.secondary}>
                        {scannerFields.find((field) => field.value === condition.field)?.label} {scannerOperators.find((op) => op.value === condition.op)?.label} {condition.value}
                      </Text>
                    ))}
                    <Toggle label="Alert me" hint="New matches after 16:00 IST on trading days" value={Boolean(scanner.alertEnabled)} onChange={(on) => void onScannerAlert(scanner.id, on)} />
                  </View>
                ))}
                {scannerRun && (
                  <View style={styles.card}>
                    <View style={styles.newsHeading}>
                      <Text style={styles.cardTitle}>Latest scan</Text>
                      <StatusBadge label={scannerRun.freshness} tone="info" />
                    </View>
                    <Text style={styles.secondary}>Source: {sourceName(scannerRun.source)} · {new Date(scannerRun.executedAt).toLocaleString()}</Text>
                    {scannerRun.results.length === 0 ? (
                      <Text style={styles.secondary}>No symbols matched these rules in this snapshot.</Text>
                    ) : scannerRun.results.map((item) => (
                      <View key={item.symbol} style={styles.listRow}>
                        <View style={styles.flexInput}>
                          <Text style={styles.primaryText}>{item.symbol} · ₹{item.lastPrice.toLocaleString('en-IN')}</Text>
                          <Text style={styles.secondary}>RSI {item.rsi14} · Volume {item.volumeRatio}x</Text>
                        </View>
                        <Text style={[styles.primaryText, { color: item.changePercent >= 0 ? colors.bullish : colors.bearish }]}>
                          {item.changePercent}%
                        </Text>
                      </View>
                    ))}
                  </View>
                )}
              </>
            )}

            {section === 'backtest' && (
              <>
                <View style={styles.notice}>
                  <Text style={styles.noticeTitle}>Illustrative simulation only</Text>
                  <Text style={styles.secondary}>The current engine uses a fixed deterministic price series and trade rule, regardless of the strategy or symbol entered. Results are illustrative, not real historical market data, and should not guide trading decisions.</Text>
                </View>
                <View style={styles.card}>
                  <Text style={styles.cardTitle}>Run a backtest</Text>
                  <TextInput value={backtestStrategy} onChangeText={setBacktestStrategy} placeholder="Strategy name" placeholderTextColor={colors.textMuted} style={styles.input} />
                  <TextInput value={backtestSymbol} onChangeText={setBacktestSymbol} autoCapitalize="characters" placeholder="Symbol (label only for this sample)" placeholderTextColor={colors.textMuted} style={styles.input} />
                  <Text style={styles.sectionTitle}>Timeframe</Text>
                  <View style={styles.choiceRow}>
                    {['5m', '15m', '1h', '1d'].map((timeframe) => (
                      <ChoiceChip key={timeframe} label={timeframe} selected={backtestTimeframe === timeframe} onPress={() => setBacktestTimeframe(timeframe)} />
                    ))}
                  </View>
                  <TextInput value={backtestCost} onChangeText={setBacktestCost} keyboardType="decimal-pad" placeholder="Transaction cost per trade ₹" placeholderTextColor={colors.textMuted} style={styles.input} />
                  <Pressable disabled={working} onPress={onRunBacktest} style={[styles.primaryButton, working && styles.disabled]}>
                    <Text style={styles.primaryButtonText}>{working ? 'Running...' : 'Run illustrative backtest'}</Text>
                  </Pressable>
                </View>
                {backtestResult && (
                  <>
                    <View style={styles.card}>
                      <View style={styles.newsHeading}>
                        <Text style={styles.cardTitle}>{backtestResult.strategyName} · {backtestResult.symbol}</Text>
                        <StatusBadge label={backtestResult.label} tone="warning" />
                      </View>
                      <Text style={styles.secondary}>{backtestResult.timeframe} · Cost ₹{backtestResult.transactionCostPerTrade.toLocaleString('en-IN')} per trade</Text>
                      <View style={styles.metrics}>
                        <Metric label="RETURN" value={`${backtestResult.totalReturnPercent}%`} />
                        <Metric label="MAX DRAWDOWN" value={`${backtestResult.maxDrawdownPercent}%`} />
                      </View>
                      <View style={styles.metrics}>
                        <Metric label="WIN RATE" value={`${backtestResult.winRatePercent}%`} />
                        <Metric label="TRADES" value={String(backtestResult.tradeCount)} />
                      </View>
                      <Text style={styles.secondary}>{backtestResult.disclaimer}</Text>
                    </View>
                    <View style={styles.card}>
                      <Text style={styles.cardTitle}>Simulated trades</Text>
                      {backtestTrades.length === 0 ? (
                        <Text style={styles.secondary}>No trades were produced by this sample run.</Text>
                      ) : backtestTrades.map((trade, index) => (
                        <View key={`${trade.entryTime}-${index}`} style={styles.listRow}>
                          <View style={styles.flexInput}>
                            <Text style={styles.primaryText}>{trade.side} · {trade.entryTime} → {trade.exitTime}</Text>
                            <Text style={styles.secondary}>₹{trade.entryPrice.toLocaleString('en-IN')} → ₹{trade.exitPrice.toLocaleString('en-IN')}</Text>
                          </View>
                          <Text style={[styles.primaryText, { color: trade.netPnl >= 0 ? colors.bullish : colors.bearish }]}>₹{trade.netPnl.toLocaleString('en-IN')}</Text>
                        </View>
                      ))}
                    </View>
                  </>
                )}
              </>
            )}

            {section === 'replay' && (
              <>
                <View style={styles.notice}>
                  <Text style={styles.noticeTitle}>Generated replay bars</Text>
                  <Text style={styles.secondary}>Replay currently uses illustrative generated candles, not exchange historical data. The symbol and timeframe label the session only.</Text>
                </View>
                <View style={styles.card}>
                  <Text style={styles.cardTitle}>Start a replay</Text>
                  <TextInput value={replaySymbol} onChangeText={setReplaySymbol} autoCapitalize="characters" placeholder="Symbol" placeholderTextColor={colors.textMuted} style={styles.input} />
                  <Text style={styles.sectionTitle}>Timeframe</Text>
                  <View style={styles.choiceRow}>
                    {['5m', '15m', '1h', '1d'].map((timeframe) => (
                      <ChoiceChip key={timeframe} label={timeframe} selected={replayTimeframe === timeframe} onPress={() => setReplayTimeframe(timeframe)} />
                    ))}
                  </View>
                  <Pressable disabled={working} onPress={onStartReplay} style={[styles.primaryButton, working && styles.disabled]}>
                    <Text style={styles.primaryButtonText}>Create replay session</Text>
                  </Pressable>
                </View>
                {replaySession && (
                  <View style={styles.card}>
                    <View style={styles.newsHeading}>
                      <View style={styles.flexInput}>
                        <Text style={styles.cardTitle}>{replaySession.symbol} · {replaySession.timeframe}</Text>
                        <Text style={styles.secondary}>Bar {replaySession.cursorIndex + 1} of {replaySession.totalBars}</Text>
                      </View>
                      <StatusBadge label={replaySession.state} tone={replaySession.state === 'COMPLETED' ? 'bullish' : 'info'} />
                    </View>
                    {replaySession.currentBar ? (
                      <View style={styles.metrics}>
                        <Metric label="OPEN" value={`₹${replaySession.currentBar.open}`} />
                        <Metric label="HIGH" value={`₹${replaySession.currentBar.high}`} />
                        <Metric label="LOW" value={`₹${replaySession.currentBar.low}`} />
                      </View>
                    ) : <Text style={styles.secondary}>No current bar.</Text>}
                    {replaySession.currentBar && (
                      <View style={styles.metrics}>
                        <Metric label="CLOSE" value={`₹${replaySession.currentBar.close}`} />
                        <Metric label="VOLUME" value={replaySession.currentBar.volume.toLocaleString('en-IN')} />
                        <Metric label="TIME" value={new Date(replaySession.currentBar.timestamp).toLocaleTimeString()} />
                      </View>
                    )}
                    <View style={styles.choiceRow}>
                      {replaySession.state === 'PLAYING' ? (
                        <ChoiceChip label="Pause" selected={false} disabled={replayWorking} onPress={() => void onReplayControl('PAUSE')} />
                      ) : (
                        <ChoiceChip label="Play" selected={false} disabled={replayWorking || replaySession.state === 'COMPLETED'} onPress={() => void onReplayControl('PLAY')} />
                      )}
                      <ChoiceChip label="Step" selected={false} disabled={replayWorking || replaySession.state !== 'PAUSED'} onPress={() => void onReplayControl('STEP')} />
                      <ChoiceChip label="Restart" selected={false} disabled={replayWorking} onPress={() => void onReplayControl('SEEK', 0)} />
                    </View>
                  </View>
                )}
              </>
            )}

            {section === 'coach' && (
              <>
                <View style={styles.card}>
                  <Text style={styles.cardTitle}>Your 7-day process review</Text>
                  {coachReview ? (
                    <>
                      <View style={styles.metrics}>
                        <Metric label="JOURNALED TRADES" value={String(coachReview.totalTrades)} />
                        <Metric label="WIN RATE" value={`${coachReview.winRatePercent}%`} />
                        <Metric label="NET P&L" value={`₹${coachReview.netPnl.toLocaleString('en-IN')}`} />
                      </View>
                      {coachInsights.length === 0 ? (
                        <Text style={styles.secondary}>No process observations are available yet.</Text>
                      ) : coachInsights.map((insight, index) => <Text key={index} style={styles.secondary}>• {insight}</Text>)}
                      <Text style={styles.secondary}>{coachReview.disclaimer}</Text>
                    </>
                  ) : <Text style={styles.secondary}>No weekly review is available yet.</Text>}
                </View>
                <View style={styles.card}>
                  <Text style={styles.cardTitle}>Process goals</Text>
                  <TextInput value={goalTitle} onChangeText={setGoalTitle} placeholder="Goal" placeholderTextColor={colors.textMuted} style={styles.input} />
                  <TextInput value={goalMetric} onChangeText={setGoalMetric} placeholder="Measurable target" placeholderTextColor={colors.textMuted} style={styles.input} />
                  <Pressable disabled={working} onPress={onCreateCoachGoal} style={[styles.primaryButton, working && styles.disabled]}>
                    <Text style={styles.primaryButtonText}>Add goal</Text>
                  </Pressable>
                  {coachGoals.length === 0 ? (
                    <Text style={styles.secondary}>No process goals saved yet.</Text>
                  ) : coachGoals.map((goal) => (
                    <View key={goal.id} style={styles.listRow}>
                      <View style={styles.flexInput}>
                        <Text style={styles.primaryText}>{goal.title}</Text>
                        <Text style={styles.secondary}>{goal.targetMetric}</Text>
                      </View>
                      <StatusBadge label={goal.completed ? 'COMPLETED' : 'ACTIVE'} tone={goal.completed ? 'bullish' : 'info'} />
                    </View>
                  ))}
                </View>
              </>
            )}
          </>
        )}
      </ScrollView>
    </View>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.metric}>
      <Text style={styles.metricLabel}>{label}</Text>
      <Text style={styles.metricValue} numberOfLines={1} adjustsFontSizeToFit>{value}</Text>
    </View>
  );
}

function ChoiceChip({
  label,
  selected,
  onPress,
  disabled = false,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.choiceChip, selected && styles.choiceChipSelected, disabled && styles.disabled]}
    >
      <Text style={[styles.choiceChipText, selected && styles.choiceChipTextSelected]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bgPrimary },
  sectionScroll: { maxHeight: 54, borderBottomWidth: 1, borderBottomColor: colors.borderSubtle },
  sectionRow: { paddingHorizontal: spacing.lg, paddingVertical: 9, gap: spacing.sm, alignItems: 'center' },
  sectionChip: { paddingHorizontal: 13, paddingVertical: 8, borderRadius: radii.full, backgroundColor: colors.bgSurface, borderWidth: 1, borderColor: colors.borderSubtle, alignItems: 'center' },
  sectionChipActive: { backgroundColor: tints.brand, borderColor: colors.brandPrimary },
  sectionChipText: { color: colors.textSecondary, fontSize: 12, fontWeight: '700' },
  sectionChipTextActive: { color: '#FFFFFF' },
  container: { flex: 1 },
  content: { padding: spacing.lg, gap: spacing.lg, paddingBottom: 36 },
  card: { padding: spacing.lg, borderRadius: radii.lg, backgroundColor: colors.bgSurface, borderWidth: 1, borderColor: colors.borderSubtle, gap: spacing.md },
  cardTitle: { color: colors.textPrimary, fontSize: 16, fontWeight: '800' },
  sectionTitle: { color: colors.textPrimary, fontSize: 13, fontWeight: '700' },
  notice: { padding: spacing.md, borderRadius: radii.md, backgroundColor: 'rgba(251, 191, 36, 0.1)', borderWidth: 1, borderColor: 'rgba(251, 191, 36, 0.4)', gap: 5 },
  noticeTitle: { color: colors.warning, fontSize: 13, fontWeight: '800' },
  secondary: { color: colors.textSecondary, fontSize: 12, lineHeight: 17 },
  primaryText: { color: colors.textPrimary, fontSize: 13, fontWeight: '700' },
  dangerText: { color: colors.bearish, fontSize: 12, fontWeight: '700' },
  warningText: { color: colors.warning, fontSize: 12 },
  input: { minHeight: 44, paddingHorizontal: spacing.md, paddingVertical: 10, borderRadius: radii.md, backgroundColor: colors.bgElevated, borderWidth: 1, borderColor: colors.borderSubtle, color: colors.textPrimary, fontSize: 14 },
  notesInput: { minHeight: 80, textAlignVertical: 'top' },
  inputRow: { flexDirection: 'row', gap: spacing.sm },
  choiceRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, alignItems: 'center' },
  choiceChip: { paddingHorizontal: spacing.md, paddingVertical: 9, borderRadius: radii.full, backgroundColor: colors.bgElevated, borderWidth: 1, borderColor: colors.borderSubtle, alignItems: 'center', justifyContent: 'center' },
  choiceChipSelected: { backgroundColor: colors.brandPrimary, borderColor: colors.brandPrimary },
  choiceChipText: { color: colors.textSecondary, fontSize: 12, fontWeight: '700' },
  choiceChipTextSelected: { color: '#FFFFFF' },
  flexInput: { flex: 1, minWidth: 0 },
  halfInput: { flex: 1, minWidth: 0 },
  primaryButton: { minHeight: 44, paddingHorizontal: spacing.lg, paddingVertical: 12, borderRadius: radii.full, backgroundColor: colors.brandPrimary, alignItems: 'center', justifyContent: 'center' },
  primaryButtonText: { color: '#FFFFFF', fontSize: 13, fontWeight: '800' },
  smallButton: { minHeight: 44, paddingHorizontal: spacing.lg, borderRadius: radii.full, backgroundColor: colors.brandPrimary, alignItems: 'center', justifyContent: 'center' },
  smallButtonText: { color: '#FFFFFF', fontSize: 12, fontWeight: '800' },
  disabled: { opacity: 0.55 },
  listRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, paddingVertical: spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.borderSubtle },
  metrics: { flexDirection: 'row', gap: spacing.sm },
  metric: { flex: 1, minWidth: 0, padding: spacing.md, borderRadius: radii.md, backgroundColor: colors.bgElevated, borderWidth: 1, borderColor: colors.borderSubtle, gap: 5 },
  metricLabel: { color: colors.textMuted, fontSize: 11, fontWeight: '800' },
  metricValue: { color: colors.textPrimary, fontSize: 14, fontWeight: '800', fontVariant: ['tabular-nums'] },
  accountRow: { gap: spacing.sm },
  healthHeader: { flexDirection: 'row', alignItems: 'baseline', gap: spacing.sm },
  healthScore: { color: colors.brandPrimary, fontSize: 22, fontWeight: '900' },
  scenarioList: { gap: spacing.sm, marginTop: spacing.sm },
  stressResult: { padding: spacing.md, borderRadius: radii.md, backgroundColor: colors.bgElevated, gap: 4 },
  newsItem: { paddingVertical: spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.borderSubtle, gap: 5 },
  newsHeading: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  newsSource: { color: colors.info, fontSize: 11, fontWeight: '700' },
});
