import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { View } from 'react-native';
import { io } from 'socket.io-client';
import { PAPER_INDICES, PaperIndex, PaperAccountDto, PaperInstrument, PaperOrderDto, PaperPositionDto, SetupDirection, SetupItem } from '@atp/types';
import { createClientOrderId } from '@atp/api-client';
import { colors, spacing } from '@atp/ui-tokens';
import { apiBaseUrl, getAccessToken, mobileApiClient, storage } from '../src/lib/secure-api';
import { PaperReport } from '../src/components/PaperReport';
import { useLiveMarket } from '../src/lib/live';
import { shareTextFile } from '../src/lib/share';
import { BarList, SplitBar } from '../src/components/MobileCharts';
import { MobileEmptyState, MobileErrorBanner, MobileLoader } from '../src/components/MobilePrimitives';
import {
  Button, Card, Choices, Field, ListRow, Metrics, Muted, Notice, Row2, Screen, Sheet, SignInGate, Strong, Toggle,
  dateTime, inr, pnlColor, signedInr, useAction, useSession, sourceName } from '../src/components/ui';

type Segment = 'STOCK' | 'OPTION' | 'FUTURE';
type View_ = 'TRADE' | 'POSITIONS' | 'HISTORY' | 'REPORT';
type MarketStatus = { open: boolean; sessionLabel: string; reason: string };
type Contracts = { atmStrike: number; strikeStep: number; lotSize: number; optionExpiries: string[]; futureExpiries: string[] };
type Fill = { id: string; orderId: string; cashDelta: number; charges: number };

const AUTO_KEY = 'atp_paper_auto_trade';
const ESTIMATE_NOTE = 'Estimated from index level and India VIX (not a market price)';

export default function PaperTradingScreen() {
  const router = useRouter();
  const signedIn = useSession();
  const [showAutoSettings, setShowAutoSettings] = useState(false);
  const params = useLocalSearchParams<{ symbol?: string }>();
  const { overview } = useLiveMarket();
  const { busy, error, message, run, setError, setMessage } = useAction();

  const [view, setView] = useState<View_>('TRADE');
  const [loading, setLoading] = useState(true);
  const [accounts, setAccounts] = useState<PaperAccountDto[]>([]);
  const [account, setAccount] = useState<PaperAccountDto | null>(null);
  const [orders, setOrders] = useState<PaperOrderDto[]>([]);
  const [positions, setPositions] = useState<PaperPositionDto[]>([]);
  const [fills, setFills] = useState<Fill[]>([]);
  const [marketStatus, setMarketStatus] = useState<MarketStatus | null>(null);
  const [aiSetups, setAiSetups] = useState<SetupItem[]>([]);
  const [sessionStream, setSessionStream] = useState<string | null>(null);

  const [segment, setSegment] = useState<Segment>('STOCK');
  const [underlying, setUnderlying] = useState<PaperIndex>('NIFTY');
  const [contracts, setContracts] = useState<Contracts | null>(null);
  const [expiry, setExpiry] = useState('');
  const [strike, setStrike] = useState('');
  const [optionType, setOptionType] = useState<'CE' | 'PE'>('CE');
  const [orderType, setOrderType] = useState<'MARKET' | 'LIMIT'>('MARKET');
  const [symbol, setSymbol] = useState('RELIANCE');
  const [quantity, setQuantity] = useState('10');
  const [price, setPrice] = useState('');
  const [priceTouched, setPriceTouched] = useState(false);
  const [quoteMeta, setQuoteMeta] = useState<string | null>(null);
  const [stopLoss, setStopLoss] = useState('');
  const [targetPrice, setTargetPrice] = useState('');
  const [trailingSl, setTrailingSl] = useState(true);

  const [autoTrade, setAutoTrade] = useState(true);
  const [autoLog, setAutoLog] = useState<string | null>(null);
  const [showNewAccount, setShowNewAccount] = useState(false);
  const [newName, setNewName] = useState('Intraday Desk');
  const [newCapital, setNewCapital] = useState('100000');
  const [closing, setClosing] = useState<string | null>(null);
  const [focused, setFocused] = useState(false);
  const pendingOrder = useRef<{ fingerprint: string; clientOrderId: string } | null>(null);
  const autoInFlight = useRef(false);

  const accountId = account?.id;
  const marketOpen = marketStatus?.open === true;
  const tradingBlocked = marketStatus !== null && !marketStatus.open;

  const livePrices = useMemo(() => {
    const map = new Map<string, number>();
    for (const i of overview?.indices ?? []) map.set(i.symbol.toUpperCase(), i.lastPrice);
    for (const st of overview?.stocks ?? []) map.set(st.symbol.toUpperCase(), st.lastPrice);
    return map;
  }, [overview]);

  const loadAccount = useCallback(async (wanted?: string) => {
    const list = (await mobileApiClient.listPaperAccounts()).data;
    setAccounts(list);
    const selected = list.find((a) => a.id === wanted) ?? list[0];
    if (!selected) {
      setAccount(null);
      setOrders([]);
      setPositions([]);
      setFills([]);
      return;
    }
    const [a, o, p, f] = await Promise.all([
      mobileApiClient.getPaperAccount(selected.id),
      mobileApiClient.listPaperOrders(selected.id),
      mobileApiClient.listPaperPositions(selected.id),
      mobileApiClient.listPaperFills(selected.id),
    ]);
    setAccount(a.data);
    setOrders(o.data);
    setPositions(p.data);
    setFills(f.data);
  }, []);

  const accountRef = useRef<string | undefined>(undefined);
  accountRef.current = accountId;

  // Background loops run only while this screen is the one on display.
  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => setFocused(false);
    }, []),
  );

  useEffect(() => {
    if (!focused || !signedIn) return;
    loadAccount(accountRef.current)
      .catch((err) => setError((err as Error).message))
      .finally(() => setLoading(false));
    mobileApiClient
      .listSetups()
      .then((r) => setAiSetups(r.data.filter((x) => x.direction === SetupDirection.BUY).slice(0, 15)))
      .catch(() => undefined);
    const status = () => mobileApiClient.getPaperMarketStatus().then((r) => setMarketStatus(r.data)).catch(() => undefined);
    void status();
    const timer = setInterval(status, 60_000);
    return () => clearInterval(timer);
  }, [focused, signedIn, loadAccount, setError]);

  useEffect(() => {
    void storage.get(AUTO_KEY).then((v) => v === 'off' && setAutoTrade(false));
  }, []);

  useEffect(() => {
    const wanted = params.symbol?.trim().toUpperCase();
    if (!wanted) return;
    setSegment('STOCK');
    setSymbol(wanted);
    setPriceTouched(false);
    setView('TRADE');
  }, [params.symbol]);

  // Server-side stop/target exits arrive over the socket, so the screen updates by itself.
  useEffect(() => {
    if (!accountId || !focused) return;
    let socket: ReturnType<typeof io> | null = null;
    let alive = true;
    void getAccessToken().then((token) => {
      if (!alive || !token) return;
      socket = io(`${apiBaseUrl}/ws`, { auth: { token }, transports: ['websocket'] });
      socket.on('connect', () => socket?.emit('paper.subscribe', { accountId }));
      socket.on('paper.session', (p: { label?: string; enabled?: boolean; symbols?: string[] }) => {
        setSessionStream(`Auto-session (${p.label ?? 'SIMULATED'}) · ${p.enabled ? 'ON' : 'OFF'} · ${p.symbols?.join(', ') || 'no symbols'}`);
      });
      socket.on('paper.order.updated', () => void loadAccount(accountId).catch(() => undefined));
    });
    return () => {
      alive = false;
      socket?.disconnect();
    };
  }, [accountId, focused, loadAccount]);

  // Option and future prices come from the server, so refresh them while such a position is open.
  const holdsContract = positions.some((p) => p.quantity > 0 && p.lastPrice !== undefined);
  useEffect(() => {
    if (!holdsContract || !accountId || !focused) return;
    const timer = setInterval(() => {
      void mobileApiClient.listPaperPositions(accountId).then((r) => setPositions(r.data)).catch(() => undefined);
    }, 30_000);
    return () => clearInterval(timer);
  }, [holdsContract, accountId, focused]);

  useEffect(() => {
    if (segment === 'STOCK' || !signedIn) return;
    let cancelled = false;
    setContracts(null);
    mobileApiClient
      .getPaperContracts(underlying)
      .then((r) => {
        if (cancelled) return;
        setContracts(r.data);
        setExpiry((segment === 'OPTION' ? r.data.optionExpiries : r.data.futureExpiries)[0] ?? '');
        setStrike(String(r.data.atmStrike));
        setQuantity(String(r.data.lotSize));
        setOrderType('MARKET');
      })
      .catch((err) => !cancelled && setError((err as Error).message));
    return () => {
      cancelled = true;
    };
  }, [segment, underlying, signedIn, setError]);

  useEffect(() => {
    if (segment === 'STOCK' || !expiry || (segment === 'OPTION' && !strike)) return;
    const base = `${underlying}-${expiry.replace(/-/g, '')}`;
    const contract = segment === 'OPTION' ? `${base}-${strike}-${optionType}` : `${base}-FUT`;
    setSymbol(contract);
    setPrice('');
    setQuoteMeta(null);
    let cancelled = false;
    // Wait for the strike to be typed out before asking for a price.
    const timer = setTimeout(() => {
      mobileApiClient
        .getPaperQuote(contract)
        .then((r) => {
          if (cancelled) return;
          setPrice(String(r.data.price));
          setQuoteMeta(ESTIMATE_NOTE);
        })
        .catch((err) => !cancelled && setError((err as Error).message));
    }, 400);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [segment, underlying, expiry, strike, optionType, setError]);

  useEffect(() => {
    if (segment !== 'STOCK' || orderType !== 'MARKET' || priceTouched) return;
    const live = livePrices.get(symbol.trim().toUpperCase());
    if (live && live > 0) {
      setPrice(String(Math.round(live * 100) / 100));
      setQuoteMeta(`Live feed (${overview?.freshness ?? 'DELAYED'})`);
    } else {
      setPrice('');
      setQuoteMeta(null);
    }
  }, [segment, symbol, orderType, priceTouched, livePrices, overview?.freshness]);

  const runAutoNow = useCallback(async () => {
    if (!accountId || autoInFlight.current) return;
    autoInFlight.current = true;
    try {
      const d = (await mobileApiClient.runPaperAiAutoTrade(accountId, { refreshScan: true, maxEntriesPerCycle: 2 })).data;
      if (d.entered.length || d.exits.closed || d.exits.updatedStops) await loadAccount(accountId);
      const skipped = d.skipped.slice(0, 3).map((x) => `${x.symbol}: ${x.reason}`).join('; ');
      setAutoLog(
        `Scanned ${d.scanned} · Entered ${d.entered.map((e) => `${e.symbol} x${e.quantity}`).join(', ') || 'none'} · ` +
          `${d.exits.updatedStops} stop(s) trailed, ${d.exits.closed} closed · Skipped ${d.skipped.length}${skipped ? ` (${skipped})` : ''}`,
      );
    } catch (err) {
      setError((err as Error).message);
    } finally {
      autoInFlight.current = false;
    }
  }, [accountId, loadAccount, setError]);

  // 3-minute entry scan + 15-second exit check while the market is open and this screen is showing.
  useEffect(() => {
    if (!autoTrade || !accountId || !marketOpen || !focused) return;
    void runAutoNow();
    const scan = setInterval(() => void runAutoNow(), 180_000);
    const exits = setInterval(() => {
      void mobileApiClient
        .evaluatePaperExits(accountId)
        .then((r) => {
          if (r.data.closed.length || r.data.updatedStops.length) void loadAccount(accountId);
        })
        .catch(() => undefined);
    }, 15_000);
    return () => {
      clearInterval(scan);
      clearInterval(exits);
    };
  }, [autoTrade, accountId, marketOpen, focused, runAutoNow, loadAccount]);

  function toggleAuto(on: boolean) {
    setAutoTrade(on);
    void storage.set(AUTO_KEY, on ? 'on' : 'off');
  }

  function saveAuto(instruments: PaperInstrument[], sizing?: 'BALANCE' | 'RISK') {
    if (!account) return;
    void run(async () => {
      setAccount((await mobileApiClient.setPaperInstruments(account.id, instruments, sizing)).data);
    });
  }

  function createAccount(name: string, capital: number) {
    void run(async () => {
      const res = await mobileApiClient.createPaperAccount(name, capital);
      setShowNewAccount(false);
      await loadAccount(res.data.id);
      return `Created ${name}.`;
    });
  }

  function submitOrder(side: SetupDirection) {
    if (!account) return;
    const qty = Number(quantity);
    const px = Number(price);
    const sl = stopLoss.trim() ? Number(stopLoss) : undefined;
    const target = targetPrice.trim() ? Number(targetPrice) : undefined;
    if (!symbol.trim() || !Number.isInteger(qty) || qty < 1 || !Number.isFinite(px) || px < 0.05) {
      setError('Enter a valid symbol, whole-number quantity (1 or more) and price (₹0.05 or more).');
      return;
    }
    void run(async () => {
      const sym = symbol.trim().toUpperCase();
      const fingerprint = JSON.stringify([account.id, sym, side, orderType, qty, px]);
      if (pendingOrder.current?.fingerprint !== fingerprint) {
        pendingOrder.current = { fingerprint, clientOrderId: createClientOrderId() };
      }
      const res = await mobileApiClient.submitPaperOrder({
        accountId: account.id,
        symbol: sym,
        side,
        orderType,
        quantity: qty,
        requestedPrice: px,
        clientOrderId: pendingOrder.current.clientOrderId,
        stopLoss: sl && sl > 0 ? sl : undefined,
        targetPrice: target && target > 0 ? target : undefined,
        trailingSl,
      });
      pendingOrder.current = null;
      await loadAccount(account.id);
      return `${side} ${qty} ${sym}: ${res.data.status}${res.data.fillPrice ? ` at ${inr(res.data.fillPrice)}` : ''}`;
    });
  }

  function fetchQuote() {
    if (!symbol.trim()) return;
    void run(async () => {
      if (segment !== 'STOCK') {
        setPrice(String((await mobileApiClient.getPaperQuote(symbol)).data.price));
        setQuoteMeta(ESTIMATE_NOTE);
        return;
      }
      const q = (await mobileApiClient.getQuote(symbol.trim().toUpperCase())).data;
      setPrice(String(q.price));
      setPriceTouched(true);
      setQuoteMeta(`${sourceName(q.source)} (${q.label}) at ${new Date(q.asOf).toLocaleTimeString()}`);
    });
  }

  function changeSegment(next: Segment) {
    setSegment(next);
    setStopLoss('');
    setTargetPrice('');
    setPriceTouched(false);
    setQuoteMeta(null);
    if (next === 'STOCK') {
      setSymbol('RELIANCE');
      setQuantity('10');
    }
  }

  function loadSetup(setup: SetupItem) {
    setSegment('STOCK');
    setSymbol(setup.symbol.split(' ')[0].toUpperCase());
    setPriceTouched(false);
    setStopLoss(String(setup.stopLoss));
    setTargetPrice(String(setup.targets[0] ?? ''));
    setTrailingSl(true);
  }

  const snapshots = positions.map((p) => {
    const ltp = p.lastPrice ?? livePrices.get(p.symbol.toUpperCase()) ?? p.averagePrice;
    const buy = orders.find((o) => o.symbol === p.symbol && o.side === SetupDirection.BUY && o.status === 'FILLED');
    return {
      ...p,
      ltp,
      unrealized: Math.round((ltp - p.averagePrice) * p.quantity * 100) / 100,
      value: p.marketValue ?? Math.round(ltp * p.quantity * 100) / 100,
      returnPct: p.averagePrice > 0 ? Math.round(((ltp - p.averagePrice) / p.averagePrice) * 10000) / 100 : 0,
      stopLoss: buy?.stopLoss,
      targetPrice: buy?.targetPrice,
      trailing: buy?.trailingSl,
    };
  });
  const unrealized = Math.round(snapshots.reduce((a, p) => a + p.unrealized, 0) * 100) / 100;
  const equity = account ? Math.round((account.cashBalance + snapshots.reduce((a, p) => a + p.value, 0)) * 100) / 100 : 0;
  const invested = positions.reduce((a, p) => a + p.quantity * p.averagePrice, 0);
  const instruments = account?.autoInstruments ?? ['STOCKS'];
  const openCount = positions.filter((p) => p.quantity > 0).length;

  return (
    <Screen onRefresh={() => loadAccount(accountId).catch((err) => setError((err as Error).message))}>
      <Notice>SIMULATED · No live orders. Fills include estimated slippage and charges.</Notice>
      <SignInGate signedIn={signedIn} what="paper trading">
        {error && <MobileErrorBanner message={error} />}
        {message && <Notice tone="success">{message}</Notice>}
        {loading ? (
          <MobileLoader label="Loading your virtual account..." />
        ) : !account ? (
          <Card title="Start with ₹1,00,000 virtual cash" subtitle="Practise market and limit orders without risking real capital.">
            <Button label="Create virtual account" disabled={busy} onPress={() => createAccount('Virtual Desk', 100000)} />
          </Card>
        ) : (
          <>
            {accounts.length > 1 && (
              <Choices
                scroll
                label="Active account"
                value={account.id}
                options={accounts.map((a) => ({ value: a.id, label: a.name }))}
                onChange={(id) => void run(() => loadAccount(id))}
              />
            )}
            <Metrics
              items={[
                { label: 'Total equity', value: inr(equity) },
                { label: 'Cash', value: inr(account.cashBalance) },
                { label: 'Open P&L', value: signedInr(unrealized), color: pnlColor(unrealized) },
                { label: 'Realized P&L', value: signedInr(account.realizedPnl), color: pnlColor(account.realizedPnl) },
                { label: 'Charges', value: inr(account.totalChargesPaid) },
              ]}
            />
            <Choices<View_>
              value={view}
              onChange={setView}
              options={[
                { value: 'TRADE', label: 'Trade' },
                { value: 'POSITIONS', label: `Positions (${openCount})` },
                { value: 'HISTORY', label: 'History' },
                { value: 'REPORT', label: 'Report' },
              ]}
            />

            {view === 'TRADE' && (
              <>
                <Notice tone={marketStatus && !marketOpen ? 'warning' : 'info'}>
                  {marketStatus ? (marketOpen ? 'NSE market open' : `Market closed (${marketStatus.sessionLabel})`) : 'Checking market status...'}
                  {marketStatus?.reason ? ` · ${marketStatus.reason}` : ''}
                </Notice>
                <Card title="Order ticket">
                  <Choices<Segment>
                    value={segment}
                    onChange={changeSegment}
                    options={[
                      { value: 'STOCK', label: 'Stock' },
                      { value: 'OPTION', label: 'Index option' },
                      { value: 'FUTURE', label: 'Index future' },
                    ]}
                  />
                  {segment !== 'STOCK' && (
                    <>
                      <Choices<PaperIndex>
                        scroll
                        label="Index"
                        value={underlying}
                        onChange={setUnderlying}
                        options={PAPER_INDICES.map((name) => ({ value: name, label: name }))}
                      />
                      {contracts ? (
                        <Choices
                          scroll
                          label="Expiry"
                          value={expiry}
                          onChange={setExpiry}
                          options={(segment === 'OPTION' ? contracts.optionExpiries : contracts.futureExpiries).map((d) => ({ value: d, label: d }))}
                        />
                      ) : (
                        <Muted>Loading contracts...</Muted>
                      )}
                    </>
                  )}
                  {segment === 'OPTION' && contracts && (
                    <>
                      <Row2>
                        <Button small variant="secondary" label={`−${contracts.strikeStep}`} onPress={() => setStrike(String(Number(strike) - contracts.strikeStep))} />
                        <Field label="Strike" value={strike} onChangeText={setStrike} keyboardType="number-pad" />
                        <Button small variant="secondary" label={`+${contracts.strikeStep}`} onPress={() => setStrike(String(Number(strike) + contracts.strikeStep))} />
                      </Row2>
                      <Choices<'CE' | 'PE'> value={optionType} onChange={setOptionType} options={[{ value: 'CE', label: 'CE (call)' }, { value: 'PE', label: 'PE (put)' }]} />
                    </>
                  )}
                  {segment !== 'STOCK' && contracts && <Muted>Lot {contracts.lotSize} · quantity must be a multiple · prices are estimates</Muted>}

                  {segment === 'STOCK' && (
                    <>
                      <Choices<'MARKET' | 'LIMIT'>
                        value={orderType}
                        onChange={(t) => {
                          setOrderType(t);
                          if (t === 'MARKET') setPriceTouched(false);
                        }}
                        options={[{ value: 'MARKET', label: 'Market' }, { value: 'LIMIT', label: 'Limit' }]}
                      />
                      {aiSetups.length > 0 && (
                        <Choices
                          scroll
                          label="Load from AI setup"
                          value={aiSetups.find((x) => x.symbol.split(' ')[0].toUpperCase() === symbol)?.id ?? ''}
                          onChange={(id) => {
                            const found = aiSetups.find((x) => x.id === id);
                            if (found) loadSetup(found);
                          }}
                          options={aiSetups.map((x) => ({ value: x.id, label: `${x.symbol.split(' ')[0]} · ${x.score}` }))}
                        />
                      )}
                    </>
                  )}

                  <Field
                    label="Symbol"
                    value={symbol}
                    editable={segment === 'STOCK'}
                    autoCapitalize="characters"
                    autoCorrect={false}
                    onChangeText={(v) => {
                      setSymbol(v.toUpperCase());
                      setPriceTouched(false);
                    }}
                  />
                  <Choices
                    label="Quick quantity"
                    value={quantity}
                    onChange={setQuantity}
                    options={(segment === 'STOCK' ? ['1', '10', '25', '50'] : [1, 2, 5].map((n) => String(n * (contracts?.lotSize ?? 0)))).map((q) => ({ value: q, label: q }))}
                  />
                  <Row2>
                    <Field label="Quantity" value={quantity} onChangeText={setQuantity} keyboardType="number-pad" />
                    <Field
                      label={orderType === 'LIMIT' ? 'Limit price ₹' : 'Market price ₹'}
                      value={price}
                      keyboardType="decimal-pad"
                      onChangeText={(v) => {
                        setPrice(v);
                        setPriceTouched(true);
                      }}
                    />
                  </Row2>
                  <Row2>
                    <Field label="Stop loss ₹" value={stopLoss} onChangeText={setStopLoss} keyboardType="decimal-pad" placeholder="Optional" />
                    <Field label="Target ₹" value={targetPrice} onChangeText={setTargetPrice} keyboardType="decimal-pad" placeholder="Optional" />
                  </Row2>
                  <Toggle label="AI trailing stop" value={trailingSl} onChange={setTrailingSl} />
                  <Muted>
                    {quoteMeta ? `Quote: ${quoteMeta}` : 'Live price fills in for tracked stocks, or tap Fetch quote'}
                    {Number(quantity) > 0 && Number(price) > 0 ? ` · Est. value ${inr(Math.round(Number(quantity) * Number(price)))}` : ''}
                  </Muted>
                  <Button small variant="secondary" icon="refresh" label="Fetch quote" disabled={busy} onPress={fetchQuote} />
                  <Row2>
                    <Button flex variant="buy" label={`Buy (${orderType})`} disabled={busy || tradingBlocked} onPress={() => submitOrder(SetupDirection.BUY)} />
                    <Button flex variant="sell" label={`Sell (${orderType})`} disabled={busy || tradingBlocked} onPress={() => submitOrder(SetupDirection.SELL)} />
                  </Row2>
                  {tradingBlocked && <Muted color={colors.warning}>Orders are disabled: {marketStatus?.reason}</Muted>}
                </Card>

                <Card title="AI auto-trade">
                  <Toggle label="Auto-trade" hint="Scans every 3 minutes while this screen is open" value={autoTrade} onChange={toggleAuto} />
                  <Button small variant="secondary" icon="options-outline" label={showAutoSettings ? 'Hide settings' : 'Auto-trade settings'} onPress={() => setShowAutoSettings(!showAutoSettings)} />
                  {showAutoSettings && (
                    <>
                    {([
                      ['STOCKS', 'Buy stocks'],
                      ['INDEX_OPTIONS', 'Buy index options (estimated prices)'],
                      ['INDEX_FUTURES', 'Buy index futures (estimated prices)'],
                    ] as const).map(([value, label]) => (
                      <Toggle
                        key={value}
                        label={label}
                        value={instruments.includes(value)}
                        onChange={(on) => saveAuto(on ? [...instruments, value] : instruments.filter((i) => i !== value))}
                      />
                    ))}
                    <Choices<'BALANCE' | 'RISK'>
                      label="Trade size"
                      value={account.autoSizing ?? 'BALANCE'}
                      onChange={(sizing) => saveAuto(instruments, sizing)}
                      options={[
                        { value: 'BALANCE', label: 'By balance (up to 25%)' },
                        { value: 'RISK', label: 'By risk limit (safer)' },
                      ]}
                    />
                    <Muted>Available {inr(Math.round(account.cashBalance))}</Muted>
                    </>
                  )}
                  <Button small variant="secondary" icon="flash-outline" label="Run AI auto-trade now" disabled={busy || !marketOpen} onPress={() => void run(runAutoNow)} />
                  {autoLog && <Muted color={colors.bullish}>{autoLog}</Muted>}
                  {sessionStream && <Muted>{sessionStream}</Muted>}
                </Card>
              </>
            )}

            {view === 'POSITIONS' && (
              <>
                {snapshots.length === 0 ? (
                  <MobileEmptyState title="No positions yet" description="Place a buy order from the Trade tab." />
                ) : (
                  <>
                    <Button
                      variant="secondary" label="Check trailing stops / targets" disabled={busy || tradingBlocked}
                      onPress={() => void run(async () => {
                        const r = (await mobileApiClient.evaluatePaperExits(account.id)).data;
                        if (r.closed.length || r.updatedStops.length) await loadAccount(account.id);
                        return `Checked ${r.checked} position(s): ${r.updatedStops.length} stop(s) trailed, ${r.closed.length} booked.`;
                      })}
                    />
                    {snapshots.map((p) => (
                      <Card key={p.symbol} title={p.symbol} subtitle={`Qty ${p.quantity} · Avg ${inr(p.averagePrice)} · LTP ${inr(p.ltp)}`}>
                        <Strong color={pnlColor(p.unrealized)}>
                          {signedInr(p.unrealized)} ({p.returnPct >= 0 ? '+' : ''}{p.returnPct}%)
                        </Strong>
                        <Muted>
                          {[p.stopLoss ? `SL ${inr(p.stopLoss)}` : '', p.targetPrice ? `Target ${inr(p.targetPrice)}` : '', p.trailing ? 'AI trail' : '', `Realized ${inr(p.realizedPnl)}`]
                            .filter(Boolean)
                            .join(' · ')}
                        </Muted>
                        <Row2>
                          <Button flex small variant="secondary" label="Chart" icon="stats-chart-outline" onPress={() => router.push(`/chart?symbol=${encodeURIComponent(p.symbol.replace(/-\d{8}.*$/, ''))}` as never)} />
                          {p.quantity > 0 && <Button flex small variant="sell" label="Close at market" disabled={busy || tradingBlocked} onPress={() => setClosing(p.symbol)} />}
                        </Row2>
                      </Card>
                    ))}
                  </>
                )}
                <Card title="Account breakdown">
                  <Muted>Cash vs invested (at cost)</Muted>
                  <SplitBar
                    parts={[
                      { label: 'Cash ₹', value: Math.max(Math.round(account.cashBalance), 0), color: colors.info },
                      { label: 'Invested ₹', value: Math.round(invested), color: colors.brandPrimary },
                    ]}
                  />
                  {positions.length > 0 && (
                    <>
                      <Muted>Realized P&L by symbol</Muted>
                      <BarList diverging format={(v) => signedInr(Math.round(v))} rows={positions.map((p) => ({ label: p.symbol, value: p.realizedPnl, sub: `Qty ${p.quantity}` }))} />
                    </>
                  )}
                  <Muted>Equity vs starting balance</Muted>
                  <BarList
                    format={(v) => inr(Math.round(v))}
                    rows={[{ label: 'Start', value: account.initialBalance }, { label: 'Equity', value: equity }, { label: 'Charges', value: account.totalChargesPaid }]}
                  />
                </Card>
              </>
            )}

            {view === 'REPORT' && <PaperReport key={account.id} accountId={account.id} />}

            {view === 'HISTORY' && (
              <>
                <Card title="Orders">
                  {orders.length === 0 ? (
                    <MobileEmptyState title="No orders yet" description="Simulated fills will show up here." />
                  ) : (
                    orders.map((o) => (
                      <View key={o.id} style={{ gap: spacing.sm }}>
                        <ListRow
                          title={`${o.side} ${o.quantity} ${o.symbol}`}
                          subtitle={[
                            dateTime(o.createdAt),
                            `${o.orderType} ${inr(o.fillPrice ?? o.requestedPrice)}`,
                            o.stopLoss ? `SL ${inr(o.stopLoss)}` : '',
                            o.targetPrice ? `T ${inr(o.targetPrice)}` : '',
                            `Charges ${inr(o.charges)}`,
                            `${o.status}${o.exitReason ? ` · ${o.exitReason}` : ''}`,
                          ].filter(Boolean).join(' · ')}
                          right={
                            o.status === 'PENDING' || o.status === 'PARTIALLY_FILLED' ? (
                              <Button small variant="secondary" label="Cancel" disabled={busy} onPress={() => void run(async () => {
                                await mobileApiClient.cancelPaperOrder(o.id);
                                await loadAccount(account.id);
                                return 'Order cancelled.';
                              })} />
                            ) : undefined
                          }
                        />
                      </View>
                    ))
                  )}
                </Card>
                <Card title="Ledger & fills" subtitle="Immutable cash entries behind this account">
                  {fills.length === 0 ? (
                    <Muted>No ledger entries yet.</Muted>
                  ) : (
                    fills.slice(0, 20).map((f) => (
                      <ListRow key={f.id} title={signedInr(f.cashDelta)} subtitle={`Charges ${inr(f.charges)} · Order ${f.orderId.slice(-6)}`} />
                    ))
                  )}
                </Card>
              </>
            )}

            <Row2>
              <Button flex small variant="secondary" icon="add" label="New" onPress={() => setShowNewAccount(true)} />
              <Button
                flex small variant="secondary" icon="checkmark-circle-outline" label="Reconcile" disabled={busy}
                onPress={() => void run(async () => {
                  const r = (await mobileApiClient.reconcilePaperAccount(account.id)).data;
                  return `Ledger ${r.balanced ? 'balanced' : 'MISMATCH'} · expected ${inr(r.expectedCash)} · actual ${inr(r.actualCash)}`;
                })}
              />
              <Button
                flex small variant="secondary" icon="download-outline" label="CSV" disabled={busy}
                onPress={() => void run(async () => {
                  await shareTextFile(`paper-trades-${account.id}.csv`, await mobileApiClient.exportPaperTradesCsv(account.id));
                })}
              />
            </Row2>
          </>
        )}
      </SignInGate>

      <Sheet visible={showNewAccount} title="New virtual account" onClose={() => setShowNewAccount(false)}>
        <Field label="Account name" value={newName} onChangeText={setNewName} />
        <Field label="Starting balance ₹ (min 1000)" value={newCapital} onChangeText={setNewCapital} keyboardType="number-pad" />
        <Button label="Create" disabled={busy} onPress={() => createAccount(newName.trim() || 'Virtual Desk', Math.max(1000, Number(newCapital) || 100000))} />
      </Sheet>

      <Sheet visible={closing !== null} title={`Close ${closing ?? ''}?`} onClose={() => setClosing(null)}>
        <Muted>The whole position is sold at the current server price.</Muted>
        <Button
          variant="sell" label="Close position" disabled={busy}
          onPress={() => {
            const sym = closing;
            setClosing(null);
            if (!sym || !account) return;
            setMessage(null);
            void run(async () => {
              await mobileApiClient.closePaperPosition(account.id, sym, createClientOrderId());
              await loadAccount(account.id);
              return `Closed ${sym}.`;
            });
          }}
        />
        <Button variant="secondary" label="Keep position" onPress={() => setClosing(null)} />
      </Sheet>
    </Screen>
  );
}
