'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import {
  CheckCircle2,
  Download,
  Plus,
  RefreshCw,
  Wallet,
  X,
} from 'lucide-react';
import { PAPER_INDICES, AutoTradeResult, PaperAccountDto, PaperInstrument, PaperOrderDto, PaperPositionDto, SetupDirection, SetupItem, pairPaperTrades, paperDay, paperSymbolLabel, istDayOf } from '@atp/types';
import { createClientOrderId } from '@atp/api-client';
import { colors } from '@atp/ui-tokens';
import { Card, EmptyState, ErrorState, LoadingState } from '../../components/ui/Primitives';
import { BarList, SplitBar } from '../../components/ui/Charts';
import { useLiveMarket } from '../../components/AppShell';
import { apiClient, submitOrderWithConfirm } from '../../lib/api';
import { OrderKind, orderLabel, orderPrices } from '../../components/OrderType';
import { PaperPerformance } from '../../components/PaperPerformance';
import { ClosedTrades, HoldingCard, HoldingView } from '../../components/paper/TradeViews';
import { TodayCard } from '../../components/paper/TodayCard';
import { MarketSentimentCompass } from '../../components/MarketSentimentCompass';

const fieldStyle: React.CSSProperties = {
  height: 36,
  padding: '0 12px',
  borderRadius: 8,
  backgroundColor: 'var(--bg-elevated)',
  color: 'var(--text-primary)',
  border: '1px solid var(--border-subtle)',
  fontSize: '0.875rem',
  minWidth: 120,
};

export default function PaperTradingPage() {
  const { overview } = useLiveMarket();
  const [accounts, setAccounts] = useState<PaperAccountDto[]>([]);
  const [account, setAccount] = useState<PaperAccountDto | null>(null);
  const [orders, setOrders] = useState<PaperOrderDto[]>([]);
  const [positions, setPositions] = useState<PaperPositionDto[]>([]);
  const [fills, setFills] = useState<Array<{ id: string; orderId: string; cashDelta: number; charges: number; createdAt?: string }>>([]);
  const [reconcileInfo, setReconcileInfo] = useState<{ expectedCash: number; actualCash: number; balanced: boolean } | null>(null);
  const [sessionStream, setSessionStream] = useState<{ label: string; snapshotAt: string; enabled: boolean; symbols: string[] } | null>(null);
  const [quoteMeta, setQuoteMeta] = useState<string | null>(null);
  const [symbol, setSymbol] = useState('RELIANCE');
  const [orderType, setOrderType] = useState<OrderKind>('MARKET');
  const [trigger, setTrigger] = useState('');
  const [quantity, setQuantity] = useState('10');
  const [price, setPrice] = useState('');
  const [stopLoss, setStopLoss] = useState('');
  const [targetPrice, setTargetPrice] = useState('');
  const [trailingSl, setTrailingSl] = useState(true);
  const [aiSetups, setAiSetups] = useState<SetupItem[]>([]);
  const [aiExitStatus, setAiExitStatus] = useState<string | null>(null);
  const [autoTradeEnabled, setAutoTradeEnabled] = useState(true);
  const [lastRun, setLastRun] = useState<(AutoTradeResult & { at: string }) | null>(null);
  const [priceTouched, setPriceTouched] = useState(false);
  const [showNewAccount, setShowNewAccount] = useState(false);
  const [newAccName, setNewAccName] = useState('Intraday Desk');
  const [newAccCapital, setNewAccCapital] = useState('100000');
  // The amount saved in Settings, when there is one, is what the form starts with.
  useEffect(() => {
    apiClient
      .getPreferences()
      .then((r) => {
        const saved = r.data.startingCash;
        if (saved) setNewAccCapital((current) => (current === '100000' ? String(saved) : current));
      })
      .catch(() => {});
  }, []);
  const [afterHours, setAfterHours] = useState(false);
  useEffect(() => {
    apiClient.getPreferences().then(({ data }) => setAfterHours(data.afterHoursOrders ?? false), () => undefined);
  }, []);
  const [marketStatus, setMarketStatus] = useState<{ open: boolean; sessionLabel: string; reason: string; istDate: string; istTime: string } | null>(null);
  const marketClosed = marketStatus !== null && !marketStatus.open;
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pendingOrderRequest = useRef<{ fingerprint: string; clientOrderId: string } | null>(null);
  const autoRunInFlight = useRef(false);
  const [segment, setSegment] = useState<'STOCK' | 'OPTION' | 'FUTURE'>('STOCK');
  const [underlying, setUnderlying] = useState('NIFTY');
  const [contracts, setContracts] = useState<{ atmStrike: number; strikeStep: number; lotSize: number; optionExpiries: string[]; futureExpiries: string[] } | null>(null);
  const [expiry, setExpiry] = useState('');
  const [strike, setStrike] = useState('');
  const [optionType, setOptionType] = useState<'CE' | 'PE'>('CE');

  const livePriceMap = useMemo(() => {
    const map = new Map<string, { price: number; changePercent: number }>();
    for (const idx of overview?.indices ?? []) {
      map.set(idx.symbol.toUpperCase(), { price: idx.lastPrice, changePercent: idx.changePercent });
    }
    for (const st of overview?.stocks ?? []) {
      map.set(st.symbol.toUpperCase(), { price: st.lastPrice, changePercent: st.changePercent });
    }
    return map;
  }, [overview]);

  // Pre-fill symbol from ?symbol= query param if present
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const sp = new URLSearchParams(window.location.search);
    const qSym = sp.get('symbol')?.trim().toUpperCase();
    if (qSym) {
      setSymbol(qSym);
      setPriceTouched(false);
    }
  }, []);

  // Option and future ticket: load expiries and the at-the-money strike for the chosen index.
  useEffect(() => {
    if (segment === 'STOCK') return;
    let cancelled = false;
    setContracts(null);
    apiClient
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
  }, [segment, underlying]);

  // The contract symbol and its estimated price follow the ticket fields.
  useEffect(() => {
    if (segment === 'STOCK' || !expiry || (segment === 'OPTION' && !strike)) return;
    const base = `${underlying}-${expiry.replace(/-/g, '')}`;
    const contract = segment === 'OPTION' ? `${base}-${strike}-${optionType}` : `${base}-FUT`;
    setSymbol(contract);
    setPrice('');
    let cancelled = false;
    apiClient
      .getPaperQuote(contract)
      .then((r) => {
        if (cancelled) return;
        setPrice(String(r.data.price));
        setQuoteMeta('Estimated from index level and India VIX (not a market price)');
      })
      .catch((err) => !cancelled && setError((err as Error).message));
    return () => {
      cancelled = true;
    };
  }, [segment, underlying, expiry, strike, optionType]);

  // Option and future prices come from the server, so refresh them while such a position is open.
  const holdsContract = positions.some((p) => p.quantity > 0 && p.lastPrice !== undefined);
  useEffect(() => {
    if (!holdsContract || !account?.id) return;
    const id = account.id;
    const timer = setInterval(() => {
      void apiClient.listPaperPositions(id).then((r) => setPositions(r.data)).catch(() => {});
    }, 30_000);
    return () => clearInterval(timer);
  }, [holdsContract, account?.id]);

  async function onToggleInstrument(instrument: PaperInstrument, on: boolean) {
    if (!account) return;
    const current = account.autoInstruments ?? ['STOCKS'];
    const next = on ? [...current, instrument] : current.filter((i) => i !== instrument);
    try {
      const res = await apiClient.setPaperInstruments(account.id, next);
      setAccount(res.data);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function onChangeSizing(sizing: 'BALANCE' | 'RISK') {
    if (!account) return;
    try {
      const res = await apiClient.setPaperInstruments(account.id, account.autoInstruments ?? ['STOCKS'], sizing);
      setAccount(res.data);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  // Auto-sync live reference price for MARKET orders when symbol changes
  useEffect(() => {
    if (segment !== 'STOCK' || orderType !== 'MARKET' || priceTouched) return;
    const live = livePriceMap.get(symbol.trim().toUpperCase());
    if (live && live.price > 0) {
      setPrice(String(Math.round(live.price * 100) / 100));
      setQuoteMeta(`Live WS (${overview?.freshness ?? 'DELAYED'})`);
    }
  }, [segment, symbol, orderType, priceTouched, livePriceMap, overview?.freshness]);

  const loadAccountData = useCallback(async (accountId?: string) => {
    const accountResponse = await apiClient.listPaperAccounts();
    setAccounts(accountResponse.data);
    const storedId =
      typeof window !== 'undefined' ? window.localStorage.getItem('atp_active_paper_account') ?? undefined : undefined;
    const targetId = accountId ?? storedId;
    const selected = accountResponse.data.find((item) => item.id === targetId) ?? accountResponse.data[0];
    if (!selected) {
      setAccount(null);
      setOrders([]);
      setPositions([]);
      setFills([]);
      return;
    }
    if (typeof window !== 'undefined') {
      window.localStorage.setItem('atp_active_paper_account', selected.id);
    }

    const [accountResult, orderResult, positionResult, fillResult] = await Promise.all([
      apiClient.getPaperAccount(selected.id),
      apiClient.listPaperOrders(selected.id),
      apiClient.listPaperPositions(selected.id),
      apiClient.listPaperFills(selected.id),
    ]);
    setAccount(accountResult.data);
    setOrders(orderResult.data);
    setPositions(positionResult.data);
    setFills(fillResult.data);
    setReconcileInfo(null);
  }, []);

  useEffect(() => {
    loadAccountData()
      .catch((err) => setError((err as Error).message))
      .finally(() => setLoading(false));
    apiClient.listSetups().then((r) => setAiSetups(r.data.filter((s) => s.direction === SetupDirection.BUY).slice(0, 15))).catch(() => {});
  }, [loadAccountData]);

  useEffect(() => {
    const refresh = () => apiClient.getPaperMarketStatus().then((r) => setMarketStatus(r.data)).catch(() => {});
    void refresh();
    const timer = setInterval(() => void refresh(), 60_000);
    return () => clearInterval(timer);
  }, []);

  // The auto-trade switch stays off after a reload once the user turns it off.
  useEffect(() => {
    if (window.localStorage.getItem('atp_paper_auto_trade') === 'off') setAutoTradeEnabled(false);
  }, []);

  useEffect(() => {
    if (!account?.id) return;
    const token = window.localStorage.getItem('atp_access_token');
    if (!token) return;
    const apiBase = (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000').replace(/\/+$/, '');
    const socket = io(`${apiBase}/ws`, {
      // Read on every (re)connect, so a refreshed token is used.
      auth: (cb) => cb({ token: window.localStorage.getItem('atp_access_token') }),
      transports: ['websocket'],
    });
    socket.on('connect', () => {
      socket.emit('paper.subscribe', { accountId: account.id });
    });
    socket.on('paper.session', (payload: { label?: string; snapshotAt?: string; enabled?: boolean; symbols?: string[] }) => {
      if (payload?.snapshotAt) {
        setSessionStream({
          label: payload.label ?? 'SIMULATED',
          snapshotAt: payload.snapshotAt,
          enabled: Boolean(payload.enabled),
          symbols: Array.isArray(payload.symbols) ? payload.symbols : [],
        });
      }
    });
    // Server-side stop/target exits arrive here, so the screen updates without a manual refresh.
    socket.on('paper.order.updated', () => {
      void loadAccountData(account.id).catch(() => {});
    });
    return () => {
      socket.disconnect();
    };
  }, [account?.id, loadAccountData]);

  async function onCreateAccount(name = 'Virtual Desk', balance?: number) {
    setWorking(true);
    setError(null);
    try {
      const response = await apiClient.createPaperAccount(name, balance);
      setShowNewAccount(false);
      await loadAccountData(response.data.id);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setWorking(false);
    }
  }

  async function onSubmitOrder(side: SetupDirection) {
    const parsedQuantity = Number(quantity);
    const prices = orderPrices({ kind: orderType, limit: price, trigger }, Number(price));
    const parsedPrice = prices?.requestedPrice ?? NaN;
    if (!account) return;
    if (!symbol.trim() || !Number.isInteger(parsedQuantity) || parsedQuantity < 1 || !prices || !Number.isFinite(parsedPrice) || parsedPrice < 0.05) {
      setError('Enter a valid symbol, whole-number quantity (>= 1), and the prices this order type needs (>= ₹0.05).');
      return;
    }

    setWorking(true);
    setError(null);
    try {
      const fingerprint = JSON.stringify([
        account.id,
        symbol.trim().toUpperCase(),
        side,
        orderType,
        parsedQuantity,
        parsedPrice,
        prices.triggerPrice,
      ]);
      if (pendingOrderRequest.current?.fingerprint !== fingerprint) {
        pendingOrderRequest.current = { fingerprint, clientOrderId: createClientOrderId() };
      }
      const requestId = pendingOrderRequest.current.clientOrderId;
      const parsedSl = stopLoss.trim() ? Number(stopLoss) : undefined;
      const parsedTarget = targetPrice.trim() ? Number(targetPrice) : undefined;
      await submitOrderWithConfirm({
        accountId: account.id,
        symbol: symbol.trim().toUpperCase(),
        side,
        ...prices,
        quantity: parsedQuantity,
        clientOrderId: requestId,
        stopLoss: parsedSl && parsedSl > 0 ? parsedSl : undefined,
        targetPrice: parsedTarget && parsedTarget > 0 ? parsedTarget : undefined,
        trailingSl,
      });
      pendingOrderRequest.current = null;
      await loadAccountData(account.id);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setWorking(false);
    }
  }

  async function onEvaluateAiExits() {
    if (!account) return;
    setWorking(true);
    setError(null);
    setAiExitStatus(null);
    try {
      const res = await apiClient.evaluatePaperExits(account.id);
      const { checked, updatedStops, closed } = res.data;
      if (closed.length > 0 || updatedStops.length > 0) {
        await loadAccountData(account.id);
      }
      setAiExitStatus(
        `AI checked ${checked} open position(s): ${updatedStops.length} trailing SL updated, ${closed.length} target/SL booked.`,
      );
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setWorking(false);
    }
  }

  const accountId = account?.id;
  const runAiAutoTradeNow = useCallback(async () => {
    if (!accountId || autoRunInFlight.current) return;
    autoRunInFlight.current = true;
    setWorking(true);
    setError(null);
    try {
      const res = await apiClient.runPaperAiAutoTrade(accountId, { refreshScan: true, maxEntriesPerCycle: 2 });
      const d = res.data;
      if (d.entered.length > 0 || d.exits.closed > 0 || d.exits.updatedStops > 0) {
        await loadAccountData(accountId);
      }
      setLastRun({ ...d, at: new Date().toLocaleTimeString('en-IN') });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      autoRunInFlight.current = false;
      setWorking(false);
    }
  }, [accountId, loadAccountData]);

  // 3-minute AI auto-trade loop + 15-second exit check during NSE market hours. Keyed on the account id only,
  // so reloading positions after a trade does not start another cycle at once.
  useEffect(() => {
    if (!autoTradeEnabled || !accountId || !marketStatus?.open) return;
    void runAiAutoTradeNow();
    const scanTimer = setInterval(() => void runAiAutoTradeNow(), 180_000);
    const exitTimer = setInterval(() => {
      void apiClient
        .evaluatePaperExits(accountId)
        .then((res) => {
          if (res.data.closed.length > 0 || res.data.updatedStops.length > 0) void loadAccountData(accountId);
        })
        .catch(() => {});
    }, 15_000);
    return () => {
      clearInterval(scanTimer);
      clearInterval(exitTimer);
    };
  }, [autoTradeEnabled, accountId, marketStatus?.open, runAiAutoTradeNow, loadAccountData]);

  async function onCancelOrder(orderId: string) {
    if (!account) return;
    setWorking(true);
    setError(null);
    try {
      await apiClient.cancelPaperOrder(orderId);
      await loadAccountData(account.id);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setWorking(false);
    }
  }

  async function onClosePosition(posSymbol: string) {
    if (!account) return;
    setWorking(true);
    setError(null);
    try {
      await apiClient.closePaperPosition(account.id, posSymbol, createClientOrderId());
      await loadAccountData(account.id);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setWorking(false);
    }
  }

  async function onExportTradesCsv() {
    if (!account) return;
    setWorking(true);
    setError(null);
    try {
      const csv = await apiClient.exportPaperTradesCsv(account.id);
      const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv; charset=utf-8' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `paper-trades-${account.id}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setWorking(false);
    }
  }

  async function onFetchQuote() {
    if (!symbol.trim()) return;
    setWorking(true);
    setError(null);
    try {
      if (segment !== 'STOCK') {
        const paper = await apiClient.getPaperQuote(symbol);
        setPrice(String(paper.data.price));
        setQuoteMeta('Estimated from index level and India VIX (not a market price)');
        return;
      }
      const res = await apiClient.getQuote(symbol.trim().toUpperCase());
      setPrice(String(res.data.price));
      setPriceTouched(true);
      setQuoteMeta(`${res.data.source} (${res.data.label}) at ${new Date(res.data.asOf).toLocaleTimeString()}`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setWorking(false);
    }
  }

  async function onReconcile() {
    if (!account) return;
    setWorking(true);
    setError(null);
    try {
      const res = await apiClient.reconcilePaperAccount(account.id);
      setReconcileInfo({ expectedCash: res.data.expectedCash, actualCash: res.data.actualCash, balanced: res.data.balanced });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setWorking(false);
    }
  }

  const { holdings, closed } = useMemo(() => pairPaperTrades(orders), [orders]);
  const today = useMemo(() => paperDay(orders, istDayOf(new Date().toISOString())), [orders]);

  // Open positions with the live price, the money put in, and the reason for the buy.
  const positionSnapshots = useMemo(() => {
    return positions
      .filter((p) => p.quantity > 0)
      .map((p) => {
        const live = livePriceMap.get(p.symbol.toUpperCase());
        const ltp = p.lastPrice ?? live?.price ?? p.averagePrice;
        const unrealizedPnl = Math.round((ltp - p.averagePrice) * p.quantity * 100) / 100;
        const marketValue = p.marketValue ?? Math.round(ltp * p.quantity * 100) / 100;
        const holding = holdings.find((h) => h.symbol === p.symbol);
        const view: HoldingView = {
          symbol: p.symbol,
          quantity: p.quantity,
          averagePrice: p.averagePrice,
          openedAt: holding?.openedAt ?? new Date().toISOString(),
          buyCharges: holding?.buyCharges ?? 0,
          stopLoss: holding?.stopLoss,
          targetPrice: holding?.targetPrice,
          trailingSl: holding?.trailingSl,
          why: holding?.why,
          ltp,
          invested: Math.round((marketValue - unrealizedPnl) * 100) / 100,
          underlyingNow: holding?.why?.underlying ? livePriceMap.get(holding.why.underlying)?.price : undefined,
        };
        return { ...view, unrealizedPnl, marketValue };
      });
  }, [positions, holdings, livePriceMap]);

  const totalUnrealizedPnl = useMemo(
    () => Math.round(positionSnapshots.reduce((a, p) => a + p.unrealizedPnl, 0) * 100) / 100,
    [positionSnapshots],
  );
  const totalMarketValue = useMemo(
    () => Math.round(positionSnapshots.reduce((a, p) => a + p.marketValue, 0) * 100) / 100,
    [positionSnapshots],
  );
  const totalEquity = account ? Math.round((account.cashBalance + totalMarketValue) * 100) / 100 : 0;

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 24 }}>
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 16,
        }}
      >
        <div>
          <h1 style={{ margin: 0, fontSize: '1.75rem', fontWeight: 500, lineHeight: 1.15, color: 'var(--text-primary)' }}>
            Paper Trading
          </h1>
          <div style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)', marginTop: 4 }}>
            Simulated execution with live market quotes, slippage, charges, and immutable cash ledger
          </div>
        </div>

        {account && (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => setShowNewAccount((v) => !v)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                height: 36,
                padding: '0 12px',
                borderRadius: 8,
                border: '1px solid var(--border-subtle)',
                backgroundColor: 'var(--bg-elevated)',
                color: 'var(--text-primary)',
                fontSize: '0.8125rem',
                fontWeight: 500,
              }}
            >
              <Plus size={14} strokeWidth={1.5} />
              New account
            </button>
            <button
              type="button"
              disabled={working}
              onClick={() => void onReconcile()}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                height: 36,
                padding: '0 12px',
                borderRadius: 8,
                border: '1px solid var(--border-subtle)',
                backgroundColor: 'transparent',
                color: 'var(--text-secondary)',
                fontSize: '0.8125rem',
              }}
            >
              <CheckCircle2 size={14} strokeWidth={1.5} />
              Reconcile
            </button>
            <button
              type="button"
              disabled={working}
              onClick={() => void onExportTradesCsv()}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                height: 36,
                padding: '0 12px',
                borderRadius: 8,
                border: '1px solid var(--border-subtle)',
                backgroundColor: 'transparent',
                color: 'var(--text-secondary)',
                fontSize: '0.8125rem',
              }}
            >
              <Download size={14} strokeWidth={1.5} />
              Export CSV
            </button>
          </div>
        )}
      </div>

      <MarketSentimentCompass />

      {error && <ErrorState message={error} />}

      {marketStatus && (
        <div
          style={{
            padding: '12px 16px',
            borderRadius: 12,
            backgroundColor: 'var(--bg-surface)',
            border: '1px solid var(--border-subtle)',
            display: 'grid',
            gap: 8,
            fontSize: '0.8125rem',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span
                style={{
                  width: 8,
                  height: 8,
                  borderRadius: '50%',
                  backgroundColor: marketStatus.open ? 'var(--bullish)' : 'var(--warning)',
                  display: 'inline-block',
                }}
              />
              <span style={{ fontWeight: 500, color: 'var(--text-primary)' }}>
                {marketStatus.open ? 'NSE Market Open · Live Price Execution' : `Market Closed (${marketStatus.sessionLabel})`}
              </span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: 'var(--text-primary)', fontWeight: 500, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={autoTradeEnabled}
                  onChange={(e) => {
                    setAutoTradeEnabled(e.target.checked);
                    window.localStorage.setItem('atp_paper_auto_trade', e.target.checked ? 'on' : 'off');
                  }}
                />
                <span>AI Auto-Trade Loop (3m scan)</span>
              </label>
              <button
                type="button"
                disabled={working || !marketStatus.open}
                title={!marketStatus.open ? marketStatus.reason : 'Scan F&O stocks and auto-enter confirmed setups'}
                onClick={() => void runAiAutoTradeNow()}
                style={{
                  height: 30,
                  padding: '0 10px',
                  borderRadius: 6,
                  border: '1px solid var(--border-subtle)',
                  backgroundColor: 'var(--bg-elevated)',
                  color: 'var(--text-primary)',
                  fontSize: '0.75rem',
                  fontWeight: 500,
                }}
              >
                Run AI Auto-Trade
              </button>
            </div>
          </div>
          <span style={{ color: 'var(--text-secondary)' }}>{marketStatus.reason}{marketClosed && afterHours ? ' Your own market orders fill at the last price.' : ''}</span>
          {account && (
            <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', alignItems: 'center', color: 'var(--text-primary)' }}>
              <span style={{ color: 'var(--text-secondary)' }}>Auto-trade buys:</span>
              {(
                [
                  ['STOCKS', 'Stocks'],
                  ['INDEX_OPTIONS', 'Index options (estimated prices)'],
                  ['INDEX_FUTURES', 'Index futures (estimated prices)'],
                ] as const
              ).map(([value, label]) => (
                <label key={value} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={(account.autoInstruments ?? ['STOCKS']).includes(value)}
                    onChange={(e) => void onToggleInstrument(value, e.target.checked)}
                  />
                  <span>{label}</span>
                </label>
              ))}
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: 'var(--text-secondary)' }}>
                Trade size
                <select
                  value={account.autoSizing ?? 'BALANCE'}
                  onChange={(e) => void onChangeSizing(e.target.value as 'BALANCE' | 'RISK')}
                  style={{ ...fieldStyle, height: 30, fontSize: '0.75rem' }}
                >
                  <option value="BALANCE">By available balance (up to 25% per trade)</option>
                  <option value="RISK">By risk limit per trade (safer)</option>
                </select>
              </label>
              <span className="tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                Available ₹{Math.round(account.cashBalance).toLocaleString('en-IN')}
              </span>
            </div>
          )}
          {account && (
            <div style={{ color: 'var(--text-secondary)' }}>
              {(account.autoSizing ?? 'BALANCE') === 'BALANCE'
                ? 'AI can use up to 25% of your money in one trade and keeps buying while there is cash and a signal.'
                : 'AI buys only as much as your per-trade risk limit allows. A large index lot may be skipped.'}
            </div>
          )}
          {lastRun && (
            <div style={{ display: 'grid', gap: 4, borderTop: '1px solid var(--border-subtle)', paddingTop: 8 }} className="tabular-nums">
              <span style={{ fontWeight: 500, color: 'var(--text-primary)' }}>
                Last AI check {lastRun.at}: {lastRun.entered.length ? `bought ${lastRun.entered.length}` : 'bought nothing'}
                {lastRun.exits.closed ? `, sold ${lastRun.exits.closed}` : ''}
                {lastRun.exits.updatedStops ? `, raised ${lastRun.exits.updatedStops} stop loss` : ''}
              </span>
              {lastRun.entered.map((e) => (
                <span key={e.symbol} style={{ color: 'var(--bullish)' }}>
                  Bought {paperSymbolLabel(e.symbol)}: {e.quantity} qty at ₹{e.fillPrice.toLocaleString('en-IN')}
                </span>
              ))}
              {lastRun.skipped.slice(0, 5).map((k) => (
                <span key={`${k.symbol}-${k.reason}`} style={{ color: 'var(--text-secondary)' }}>
                  Not bought: {k.symbol}. {k.reason}
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {showNewAccount && (
        <Card title="Create virtual account" subtitle="Add a separate simulated desk with custom starting capital">
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
            <input
              aria-label="Account name"
              value={newAccName}
              onChange={(e) => setNewAccName(e.target.value)}
              placeholder="Account name"
              style={fieldStyle}
            />
            <input
              aria-label="Starting balance"
              type="number"
              min={1000}
              value={newAccCapital}
              onChange={(e) => setNewAccCapital(e.target.value)}
              placeholder="Initial balance (₹)"
              style={fieldStyle}
            />
            <button
              type="button"
              disabled={working}
              onClick={() => void onCreateAccount(newAccName.trim() || 'Virtual Desk', Math.max(1000, Number(newAccCapital) || 100000))}
              style={{
                height: 36,
                padding: '0 16px',
                borderRadius: 8,
                border: 'none',
                backgroundColor: '#ededed',
                color: '#141415',
                fontWeight: 500,
                fontSize: '0.875rem',
              }}
            >
              Create
            </button>
          </div>
        </Card>
      )}

      {loading ? (
        <Card>
          <LoadingState label="Loading your virtual trading accounts" />
        </Card>
      ) : !account ? (
        <Card title="Start Paper Trading" subtitle="Practice with ₹1,00,000 virtual capital">
          <div style={{ display: 'grid', gap: 12, justifyItems: 'start' }}>
            <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: '0.875rem' }}>
              Create a virtual trading account to practice market &amp; limit orders with realistic slippage and charges.
            </p>
            <button
              type="button"
              onClick={() => void onCreateAccount('Virtual Desk', 100000)}
              disabled={working}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 8,
                height: 36,
                padding: '0 16px',
                borderRadius: 8,
                border: 'none',
                backgroundColor: '#ededed',
                color: '#141415',
                fontWeight: 500,
                fontSize: '0.875rem',
              }}
            >
              <Wallet size={16} strokeWidth={1.5} />
              {working ? 'Creating account...' : 'Create ₹1,00,000 virtual account'}
            </button>
          </div>
        </Card>
      ) : (
        <>
          {accounts.length > 1 && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <span style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)' }}>Active account</span>
              <select
                value={account.id}
                onChange={(event) => {
                  setLoading(true);
                  setError(null);
                  loadAccountData(event.target.value)
                    .catch((err) => setError((err as Error).message))
                    .finally(() => setLoading(false));
                }}
                style={fieldStyle}
              >
                {accounts.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div
            className="tabular-nums"
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))',
              gap: 12,
            }}
          >
            {[
              ['Total equity (live)', `₹${totalEquity.toLocaleString('en-IN')}`, 'var(--text-primary)'],
              ['Virtual cash', `₹${account.cashBalance.toLocaleString('en-IN')}`, 'var(--text-primary)'],
              [
                'Unrealized MTM P&L',
                `${totalUnrealizedPnl >= 0 ? '+' : '−'}₹${Math.abs(totalUnrealizedPnl).toLocaleString('en-IN')}`,
                totalUnrealizedPnl >= 0 ? 'var(--bullish)' : 'var(--bearish)',
              ],
              [
                'Realized P&L',
                `${account.realizedPnl >= 0 ? '+' : '−'}₹${Math.abs(account.realizedPnl).toLocaleString('en-IN')}`,
                account.realizedPnl >= 0 ? 'var(--bullish)' : 'var(--bearish)',
              ],
              ['Charges paid', `₹${account.totalChargesPaid.toLocaleString('en-IN')}`, 'var(--text-secondary)'],
            ].map(([label, value, clr]) => (
              <div
                key={label}
                style={{
                  padding: '12px 16px',
                  borderRadius: 12,
                  backgroundColor: 'var(--bg-surface)',
                  border: '1px solid var(--border-subtle)',
                  display: 'grid',
                  gap: 4,
                }}
              >
                <div style={{ color: 'var(--text-secondary)', fontSize: '0.75rem' }}>{label}</div>
                <div style={{ color: clr, fontSize: '1.25rem', fontWeight: 500, lineHeight: 1.15 }}>{value}</div>
              </div>
            ))}
          </div>

          <TodayCard today={today} />

          <Card title="What you hold now" subtitle="Money used, price now, where it will sell, and why AI bought it">
            {positionSnapshots.length === 0 ? (
              <EmptyState title="Nothing bought right now" description="AI buys when it finds a setup during market hours. You can also buy yourself below." />
            ) : (
              <div style={{ display: 'grid', gap: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                  <button
                    type="button"
                    disabled={working || (marketStatus !== null && !marketStatus.open)}
                    onClick={() => void onEvaluateAiExits()}
                    style={{
                      height: 32,
                      padding: '0 12px',
                      borderRadius: 6,
                      border: '1px solid var(--border-subtle)',
                      backgroundColor: 'var(--bg-elevated)',
                      color: 'var(--text-primary)',
                      fontSize: '0.75rem',
                      fontWeight: 500,
                    }}
                  >
                    Check stop loss / target now
                  </button>
                </div>
                {aiExitStatus && <div style={{ fontSize: '0.8125rem', color: 'var(--bullish)' }}>{aiExitStatus}</div>}
                {positionSnapshots.map((position) => (
                  <HoldingCard
                    key={position.symbol}
                    h={position}
                    closeDisabled={working || (marketClosed && !afterHours)}
                    onClose={() => void onClosePosition(position.symbol)}
                  />
                ))}
              </div>
            )}
          </Card>

          <Card title="Profit and loss" subtitle="Each finished trade, day by day">
            {closed.length === 0 ? (
              <EmptyState title="No finished trades yet" description="When something is sold, its profit or loss shows here." />
            ) : (
              <ClosedTrades trades={closed} />
            )}
          </Card>

          <Card title="Buy or sell yourself" subtitle="Practice order with virtual money">
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void onSubmitOrder(SetupDirection.BUY);
              }}
              style={{ display: 'grid', gap: 12 }}
            >
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                <select
                  aria-label="Instrument type"
                  value={segment}
                  onChange={(e) => {
                    const next = e.target.value as 'STOCK' | 'OPTION' | 'FUTURE';
                    setSegment(next);
                    setStopLoss('');
                    setTargetPrice('');
                    setPriceTouched(false);
                    setQuoteMeta(null);
                    if (next === 'STOCK') {
                      setSymbol('RELIANCE');
                      setQuantity('10');
                    }
                  }}
                  style={fieldStyle}
                >
                  <option value="STOCK">Stock</option>
                  <option value="OPTION">Index option</option>
                  <option value="FUTURE">Index future</option>
                </select>
                {segment !== 'STOCK' && (
                  <>
                    <select aria-label="Index" value={underlying} onChange={(e) => setUnderlying(e.target.value)} style={fieldStyle}>
                      {PAPER_INDICES.map((name) => (
                        <option key={name} value={name}>
                          {name}
                        </option>
                      ))}
                    </select>
                    <select aria-label="Expiry" value={expiry} onChange={(e) => setExpiry(e.target.value)} style={fieldStyle}>
                      {((segment === 'OPTION' ? contracts?.optionExpiries : contracts?.futureExpiries) ?? []).map((d) => (
                        <option key={d} value={d}>
                          {d}
                        </option>
                      ))}
                    </select>
                  </>
                )}
                {segment === 'OPTION' && (
                  <>
                    <input
                      aria-label="Strike"
                      type="number"
                      step={contracts?.strikeStep ?? 50}
                      value={strike}
                      onChange={(e) => setStrike(e.target.value)}
                      style={{ ...fieldStyle, width: 120 }}
                    />
                    <select aria-label="Call or put" value={optionType} onChange={(e) => setOptionType(e.target.value as 'CE' | 'PE')} style={fieldStyle}>
                      <option value="CE">CE (call)</option>
                      <option value="PE">PE (put)</option>
                    </select>
                  </>
                )}
                {segment !== 'STOCK' && contracts && (
                  <span style={{ color: 'var(--text-muted)', fontSize: '0.75rem' }}>
                    Lot {contracts.lotSize} · quantity must be a multiple · prices are estimates
                  </span>
                )}
              </div>

              <datalist id="fno-symbol-list">
                {(overview?.stocks ?? []).map((st) => (
                  <option key={st.symbol} value={st.symbol} />
                ))}
                {(overview?.indices ?? []).map((idx) => (
                  <option key={idx.symbol} value={idx.symbol} />
                ))}
              </datalist>

              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                {(['MARKET', 'LIMIT', 'STOP', 'STOP_LIMIT'] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => {
                      setOrderType(t);
                      if (t === 'MARKET') setPriceTouched(false);
                    }}
                    style={{
                      height: 32,
                      padding: '0 12px',
                      borderRadius: 6,
                      border: `1px solid ${orderType === t ? 'var(--border-strong)' : 'var(--border-subtle)'}`,
                      backgroundColor: orderType === t ? 'var(--bg-elevated)' : 'transparent',
                      color: orderType === t ? 'var(--text-primary)' : 'var(--text-secondary)',
                      fontSize: '0.75rem',
                      fontWeight: 500,
                    }}
                  >
                    {t.replace('_', '-')}
                  </button>
                ))}
                <div style={{ display: 'flex', gap: 6, marginLeft: 'auto', flexWrap: 'wrap' }}>
                  {(segment === 'STOCK' ? ['1', '10', '25', '50'] : contracts ? [1, 2, 5].map((n) => String(n * contracts.lotSize)) : []).map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => setQuantity(q)}
                      style={{
                        height: 28,
                        padding: '0 8px',
                        borderRadius: 6,
                        border: '1px solid var(--border-subtle)',
                        backgroundColor: quantity === q ? 'var(--bg-elevated)' : 'transparent',
                        color: 'var(--text-secondary)',
                        fontSize: '0.75rem',
                      }}
                    >
                      Qty {q}
                    </button>
                  ))}
                </div>
              </div>

              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                <input
                  aria-label="Symbol"
                  list="fno-symbol-list"
                  value={symbol}
                  readOnly={segment !== 'STOCK'}
                  onChange={(event) => {
                    setSymbol(event.target.value.toUpperCase());
                    setPriceTouched(false);
                  }}
                  placeholder="Symbol"
                  style={fieldStyle}
                />
                <input
                  aria-label="Quantity"
                  type="number"
                  min={1}
                  step={1}
                  value={quantity}
                  onChange={(event) => setQuantity(event.target.value)}
                  placeholder="Quantity"
                  style={{ ...fieldStyle, width: 110 }}
                />
                {(orderType === 'STOP' || orderType === 'STOP_LIMIT') && (
                  <input
                    aria-label="Trigger price"
                    type="number"
                    min={0.05}
                    step="0.05"
                    value={trigger}
                    onChange={(event) => setTrigger(event.target.value)}
                    placeholder="Trigger (₹)"
                    style={{ ...fieldStyle, width: 140 }}
                  />
                )}
                {orderType !== 'STOP' && <input
                  aria-label="Reference price"
                  type="number"
                  min={0.05}
                  step="0.05"
                  value={price}
                  onChange={(event) => {
                    setPrice(event.target.value);
                    setPriceTouched(true);
                  }}
                  placeholder={orderType === 'MARKET' ? 'Market price (₹)' : 'Limit price (₹)'}
                  style={{ ...fieldStyle, width: 140 }}
                />}
                <input
                  aria-label="Stop loss"
                  type="number"
                  min={0.05}
                  step="0.05"
                  value={stopLoss}
                  onChange={(event) => setStopLoss(event.target.value)}
                  placeholder="SL (₹)"
                  style={{ ...fieldStyle, width: 100 }}
                />
                <input
                  aria-label="Target price"
                  type="number"
                  min={0.05}
                  step="0.05"
                  value={targetPrice}
                  onChange={(event) => setTargetPrice(event.target.value)}
                  placeholder="Target (₹)"
                  style={{ ...fieldStyle, width: 110 }}
                />
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.8125rem', color: 'var(--text-secondary)' }}>
                  <input type="checkbox" checked={trailingSl} onChange={(e) => setTrailingSl(e.target.checked)} />
                  <span>AI Trailing SL</span>
                </label>
                <button
                  type="button"
                  disabled={working}
                  onClick={() => void onFetchQuote()}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    height: 36,
                    padding: '0 12px',
                    borderRadius: 8,
                    border: '1px solid var(--border-subtle)',
                    backgroundColor: 'var(--bg-elevated)',
                    color: 'var(--text-primary)',
                    fontSize: '0.8125rem',
                    fontWeight: 500,
                  }}
                >
                  <RefreshCw size={14} strokeWidth={1.5} />
                  Fetch quote
                </button>
                <button
                  type="submit"
                  disabled={working || (marketClosed && !(afterHours && orderType === 'MARKET'))}
                  title={marketClosed && !(afterHours && orderType === 'MARKET') ? marketStatus.reason : marketClosed ? 'Execute simulated buy at the last price' : 'Execute simulated buy at live server price'}
                  style={{
                    height: 36,
                    padding: '0 16px',
                    borderRadius: 8,
                    border: 'none',
                    backgroundColor: 'var(--bullish)',
                    color: '#0f0f10',
                    fontWeight: 500,
                    fontSize: '0.875rem',
                  }}
                >
                  {working ? 'Submitting...' : `Buy (${orderType.replace('_', '-')})`}
                </button>
                <button
                  type="button"
                  disabled={working || (marketClosed && !(afterHours && orderType === 'MARKET'))}
                  title={marketClosed && !(afterHours && orderType === 'MARKET') ? marketStatus.reason : marketClosed ? 'Execute simulated sell at the last price' : 'Execute simulated sell at live server price'}
                  onClick={() => void onSubmitOrder(SetupDirection.SELL)}
                  style={{
                    height: 36,
                    padding: '0 16px',
                    borderRadius: 8,
                    border: 'none',
                    backgroundColor: 'var(--bearish)',
                    color: '#fff',
                    fontWeight: 500,
                    fontSize: '0.875rem',
                  }}
                >
                  {`Sell (${orderType.replace('_', '-')})`}
                </button>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                <div style={{ color: 'var(--text-muted)', fontSize: '0.75rem' }} className="tabular-nums">
                  {quoteMeta ? `Quote: ${quoteMeta}` : 'Live price auto-fills for tracked stocks, or click Fetch quote'}
                  {Number(quantity) > 0 && Number(orderType === 'STOP' ? trigger : price) > 0
                    ? ` · Est. order value ₹${Math.round(Number(quantity) * Number(orderType === 'STOP' ? trigger : price)).toLocaleString('en-IN')}`
                    : ''}
                </div>
                {aiSetups.length > 0 && (
                  <select
                    aria-label="Load from AI Setup"
                    defaultValue=""
                    onChange={(e) => {
                      const found = aiSetups.find((s) => s.id === e.target.value);
                      if (!found) return;
                      setSegment('STOCK');
                      const sym = found.symbol.split(' ')[0].toUpperCase();
                      setSymbol(sym);
                      setPriceTouched(false);
                      setStopLoss(String(found.stopLoss));
                      setTargetPrice(String(found.targets[0] ?? ''));
                      setTrailingSl(true);
                    }}
                    style={{ ...fieldStyle, height: 32, fontSize: '0.75rem' }}
                  >
                    <option value="">Load from AI Trade Desk setup...</option>
                    {aiSetups.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.symbol} · Score {s.score}/100 · SL ₹{s.stopLoss} · T1 ₹{s.targets[0]}
                      </option>
                    ))}
                  </select>
                )}
              </div>
              {reconcileInfo && (
                <div
                  className="tabular-nums"
                  style={{
                    padding: '8px 12px',
                    borderRadius: 8,
                    backgroundColor: 'var(--bg-elevated)',
                    border: '1px solid var(--border-subtle)',
                    fontSize: '0.8125rem',
                    color: reconcileInfo.balanced ? 'var(--bullish)' : 'var(--bearish)',
                  }}
                >
                  Ledger {reconcileInfo.balanced ? 'BALANCED' : 'MISMATCH'} · Expected ₹{reconcileInfo.expectedCash.toLocaleString('en-IN')} · Actual ₹{reconcileInfo.actualCash.toLocaleString('en-IN')}
                </div>
              )}
              {sessionStream && (
                <div
                  style={{
                    padding: '8px 12px',
                    borderRadius: 8,
                    backgroundColor: 'var(--bg-elevated)',
                    fontSize: '0.8125rem',
                    color: 'var(--text-secondary)',
                  }}
                >
                  Auto-session stream ({sessionStream.label}) · {sessionStream.enabled ? 'ENABLED' : 'OFF'} · Symbols: {sessionStream.symbols.length ? sessionStream.symbols.join(', ') : 'None'} · {new Date(sessionStream.snapshotAt).toLocaleTimeString()}
                </div>
              )}
            </form>
          </Card>

          <Card title="All orders" subtitle="Every buy and sell order">
            {orders.length === 0 ? (
              <EmptyState title="No orders yet" description="Your simulated orders will appear here." />
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8125rem' }} className="tabular-nums">
                  <thead>
                    <tr style={{ borderBottom: '1px solid var(--border-subtle)', color: 'var(--text-muted)', textAlign: 'left' }}>
                      <th style={{ padding: '8px 12px', fontWeight: 500 }}>Time</th>
                      <th style={{ padding: '8px 12px', fontWeight: 500 }}>Symbol</th>
                      <th style={{ padding: '8px 12px', fontWeight: 500 }}>Side</th>
                      <th style={{ padding: '8px 12px', fontWeight: 500 }}>Qty</th>
                      <th style={{ padding: '8px 12px', fontWeight: 500 }}>Fill</th>
                      <th style={{ padding: '8px 12px', fontWeight: 500 }}>SL / Target</th>
                      <th style={{ padding: '8px 12px', fontWeight: 500 }}>Charges</th>
                      <th style={{ padding: '8px 12px', fontWeight: 500 }}>Status / Reason</th>
                    </tr>
                  </thead>
                  <tbody>
                    {orders.map((order) => (
                      <tr key={order.id} style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                        <td style={{ padding: '8px 12px', color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>
                          {new Date(order.createdAt).toLocaleString('en-IN')}
                        </td>
                        <td style={{ padding: '8px 12px', fontWeight: 500, color: 'var(--text-primary)' }}>{order.symbol}</td>
                        <td style={{ padding: '8px 12px', color: order.side === SetupDirection.BUY ? 'var(--bullish)' : 'var(--bearish)' }}>
                          {order.side} ({orderLabel(order)})
                        </td>
                        <td style={{ padding: '8px 12px' }}>{order.requestedQuantity ? `${order.quantity} of ${order.requestedQuantity}` : order.quantity}</td>
                        <td style={{ padding: '8px 12px' }}>
                          ₹{(order.fillPrice ?? order.requestedPrice).toLocaleString('en-IN')}
                        </td>
                        <td style={{ padding: '8px 12px', color: 'var(--text-secondary)' }}>
                          {order.stopLoss || order.targetPrice
                            ? `${order.stopLoss ? `SL ₹${order.stopLoss}` : '—'} / ${order.targetPrice ? `T ₹${order.targetPrice}` : '—'}`
                            : '—'}
                        </td>
                        <td style={{ padding: '8px 12px' }}>₹{order.charges.toLocaleString('en-IN')}</td>
                        <td style={{ padding: '8px 12px', display: 'flex', alignItems: 'center', gap: 8 }}>
                          <span style={{ color: 'var(--text-secondary)' }}>
                            {order.status}
                            {order.exitReason ? ` · ${order.exitReason}` : ''}
                          </span>
                          {(order.status === 'PENDING' || order.status === 'PARTIALLY_FILLED') && (
                            <button
                              type="button"
                              disabled={working}
                              onClick={() => void onCancelOrder(order.id)}
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 4,
                                height: 26,
                                padding: '0 8px',
                                borderRadius: 6,
                                border: '1px solid var(--border-subtle)',
                                backgroundColor: 'transparent',
                                color: 'var(--bearish)',
                                fontSize: '0.75rem',
                              }}
                            >
                              <X size={12} strokeWidth={1.5} />
                              Cancel
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <Card title="Account breakdown" subtitle="Cash allocation, realized P&L by symbol, and equity">
            {(() => {
              const invested = positions.reduce((a, p) => a + p.quantity * p.averagePrice, 0);
              return (
                <div style={{ display: 'grid', gap: 20 }}>
                  <div>
                    <div style={{ fontSize: '0.8125rem', fontWeight: 500, color: 'var(--text-secondary)', marginBottom: 8 }}>
                      Cash vs invested (at cost)
                    </div>
                    <SplitBar
                      parts={[
                        { label: 'Cash ₹' + Math.round(account.cashBalance).toLocaleString('en-IN'), value: Math.round(Math.max(account.cashBalance, 0)), color: colors.info },
                        { label: 'Invested ₹' + Math.round(invested).toLocaleString('en-IN'), value: Math.round(invested), color: colors.brandPrimary },
                      ]}
                    />
                  </div>
                  {positions.length > 0 && (
                    <div>
                      <div style={{ fontSize: '0.8125rem', fontWeight: 500, color: 'var(--text-secondary)', marginBottom: 8 }}>
                        Realized P&amp;L by symbol
                      </div>
                      <BarList
                        diverging
                        format={(v) => (v >= 0 ? '+' : '−') + '₹' + Math.abs(Math.round(v)).toLocaleString('en-IN')}
                        rows={positions.map((p) => ({ label: p.symbol, value: p.realizedPnl, sub: 'Qty ' + p.quantity }))}
                      />
                    </div>
                  )}
                  <div>
                    <div style={{ fontSize: '0.8125rem', fontWeight: 500, color: 'var(--text-secondary)', marginBottom: 8 }}>
                      Equity vs starting balance
                    </div>
                    <BarList
                      format={(v) => '₹' + Math.round(v).toLocaleString('en-IN')}
                      rows={[
                        { label: 'Start', value: account.initialBalance },
                        { label: 'Live equity', value: totalEquity },
                        { label: 'Charges', value: account.totalChargesPaid },
                      ]}
                    />
                  </div>
                </div>
              );
            })()}
          </Card>

          <Card title="Ledger & fills" subtitle="Immutable cash ledger entries backing this virtual account">
            {fills.length === 0 ? (
              <EmptyState title="No ledger entries yet" description="Filled orders will record immutable cash deltas here." />
            ) : (
              <div style={{ display: 'grid', gap: 8 }} className="tabular-nums">
                {fills.slice(0, 20).map((f) => (
                  <div
                    key={f.id}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      gap: 12,
                      flexWrap: 'wrap',
                      padding: '8px 12px',
                      borderRadius: 8,
                      backgroundColor: 'var(--bg-elevated)',
                      fontSize: '0.8125rem',
                    }}
                  >
                    <span style={{ color: f.cashDelta >= 0 ? 'var(--bullish)' : 'var(--bearish)', fontWeight: 500 }}>
                      {f.cashDelta >= 0 ? '+' : '−'}₹{Math.abs(f.cashDelta).toLocaleString('en-IN')}
                    </span>
                    <span style={{ color: 'var(--text-secondary)' }}>
                      Charges ₹{f.charges.toLocaleString('en-IN')} · Order {f.orderId.slice(-6)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <PaperPerformance accountId={account.id} version={fills.length} />
        </>
      )}
    </div>
  );
}
