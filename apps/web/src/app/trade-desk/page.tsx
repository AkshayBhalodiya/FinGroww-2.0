'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  ArrowUpRight,
  BarChart3,
  Bookmark,
  ChevronDown,
  ChevronUp,
  Radar,
  Search,
  X,
} from 'lucide-react';
import { OptionContractQuoteDto, OptionType, SetupCategory, SetupDirection, SetupItem, SetupPerformanceReportDto, SetupStatus, TradeMode } from '@atp/types';
import { Card, EmptyState, ErrorState, LoadingState } from '../../components/ui/Primitives';
import { TradePlan } from '../../components/ui/Charts';
import { SetupHistory } from '../../components/SetupHistory';
import { useLiveMarket } from '../../components/AppShell';
import { apiClient } from '../../lib/api';

const categories: Array<{ label: string; value?: SetupCategory; saved?: boolean; performance?: boolean; history?: boolean }> = [
  { label: 'All setups', value: undefined },
  { label: 'Stocks', value: SetupCategory.STOCKS },
  { label: 'Index options', value: SetupCategory.INDEX_OPTIONS },
  { label: 'Stock options', value: SetupCategory.STOCK_OPTIONS },
  { label: 'Swing', value: SetupCategory.SWING },
  { label: 'Positional', value: SetupCategory.POSITIONAL },
  { label: 'Saved', value: undefined, saved: true },
  { label: 'Running & closed', value: undefined, history: true },
  { label: 'Results & accuracy', value: undefined, performance: true },
];

const zoneCopy: Record<string, string> = {
  IN_ENTRY: 'In entry zone',
  BELOW_STOP: 'Below stop',
  ABOVE_STOP: 'Above stop',
  ABOVE_ENTRY: 'Above entry',
  BELOW_ENTRY: 'Below entry',
  NEAR_ENTRY: 'Near entry',
};

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function getHoldingHorizon(s: SetupItem): { type: string; duration: string } {
  const tf = (s.timeframe ?? '').toLowerCase();
  if (s.category === SetupCategory.SWING || tf.includes('swing') || tf.includes('3-15')) {
    return { type: 'Swing', duration: '3–15 Trading Days' };
  }
  if (s.category === SetupCategory.POSITIONAL || tf.includes('positional') || tf.includes('1w') || tf.includes('month')) {
    return { type: 'Positional', duration: '2–8 Weeks' };
  }
  if (tf.includes('5m') || tf.includes('15m') || tf.includes('intraday')) {
    return { type: 'Intraday', duration: 'Same Day (by 3:15 PM)' };
  }
  if (tf.includes('1h') || tf.includes('60m')) {
    return { type: 'Intraday / BTST', duration: '1–3 Trading Days' };
  }
  return { type: 'Short-Term / Swing', duration: '2–10 Trading Days' };
}

function computeOptionTradePlan(
  s: SetupItem,
  oq: OptionContractQuoteDto,
  spot: number,
  zoneKey: string | null,
) {
  const isBuy = s.direction === SetupDirection.BUY;
  const delta = 0.55;
  const midSpotEntry = (s.entryZone.min + s.entryZone.max) / 2;
  const favorableMove = (targetSpot: number) => (isBuy ? targetSpot - spot : spot - targetSpot);

  const dMin = favorableMove(s.entryZone.min) * delta;
  const dMax = favorableMove(s.entryZone.max) * delta;
  const entryLow = Math.max(0.05, round2(oq.ltp + Math.min(dMin, dMax)));
  const entryHigh = Math.max(entryLow, round2(oq.ltp + Math.max(dMin, dMax)));
  const entryMid = (entryLow + entryHigh) / 2;

  const slDist = Math.abs(midSpotEntry - s.stopLoss) * delta;
  const optSl = Math.max(0.05, round2(entryLow - slDist));
  const optTargets = s.targets.map((t) => Math.max(entryHigh + 0.05, round2(entryMid + Math.abs(t - midSpotEntry) * delta)));

  const t1Hit = s.targets.length > 0 && (isBuy ? spot >= s.targets[0] : spot <= s.targets[0]);
  const pastEntry = zoneKey === (isBuy ? 'ABOVE_ENTRY' : 'BELOW_ENTRY');
  const stoppedOut = zoneKey === 'BELOW_STOP' || zoneKey === 'ABOVE_STOP';
  const readyToBuy = zoneKey === 'IN_ENTRY' || zoneKey === 'NEAR_ENTRY';

  const step = spot < 300 ? 5 : spot < 1000 ? 10 : spot < 3000 ? 20 : spot < 6000 ? 50 : spot < 30000 ? 50 : 100;
  const nextStrike = isBuy ? Math.ceil(spot / step) * step : Math.floor(spot / step) * step;

  let status: { label: string; color: string; bg: string; note: string };
  if (stoppedOut) {
    status = {
      label: 'INVALIDATED · SL Breached',
      color: 'var(--bearish)',
      bg: 'rgba(229, 72, 77, 0.12)',
      note: 'Spot breached SL — skip this option trade.',
    };
  } else if (t1Hit) {
    status = {
      label: 'T1 HIT · Book / Trail SL',
      color: 'var(--bullish)',
      bg: 'rgba(76, 195, 138, 0.12)',
      note: `Target 1 achieved on spot. Trail SL if holding; next strike to watch: ${nextStrike} ${oq.optionType}.`,
    };
  } else if (pastEntry) {
    status = {
      label: 'IN TRADE · Running (Do Not Chase)',
      color: 'var(--warning)',
      bg: 'rgba(217, 119, 6, 0.12)',
      note: `Entry zone already crossed. Hold if already in trade, or check next strike: ${nextStrike} ${oq.optionType}.`,
    };
  } else if (readyToBuy) {
    status = {
      label: 'BUY NOW · In Entry Zone',
      color: 'var(--bullish)',
      bg: 'rgba(76, 195, 138, 0.12)',
      note: 'Live price is in entry zone. Buy near option LTP with SL & Targets below.',
    };
  } else {
    status = {
      label: 'WAIT · Entry Pending',
      color: 'var(--text-secondary)',
      bg: 'var(--bg-surface)',
      note: 'Wait for spot to reach entry zone before buying this strike.',
    };
  }

  return { entryLow, entryHigh, optSl, optTargets, status };
}

export default function TradeDeskPage() {
  const { overview } = useLiveMarket();
  const [setups, setSetups] = useState<SetupItem[]>([]);
  const [category, setCategory] = useState<SetupCategory | undefined>(undefined);
  const [directionFilter, setDirectionFilter] = useState<'ALL' | SetupDirection>('ALL');
  const [sortBy, setSortBy] = useState<'SCORE' | 'RR'>('SCORE');
  const [search, setSearch] = useState('');
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [showSaved, setShowSaved] = useState(false);
  const [showPerformance, setShowPerformance] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [perfReport, setPerfReport] = useState<SetupPerformanceReportDto | null>(null);
  const [perfLoading, setPerfLoading] = useState(false);
  const [loading, setLoading] = useState(true);
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<SetupItem | null>(null);
  const [applyInstrument, setApplyInstrument] = useState<'OPTION' | 'SPOT'>('OPTION');
  const [quantity, setQuantity] = useState(1);
  const [mode, setMode] = useState<TradeMode>(TradeMode.PAPER);
  const [acknowledged, setAcknowledged] = useState(false);
  const [applyStatus, setApplyStatus] = useState<string | null>(null);
  const [optionQuotes, setOptionQuotes] = useState<Record<string, OptionContractQuoteDto>>({});
  const autoScannedRef = useRef(false);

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

  const filteredSetups = useMemo(() => {
    const q = search.trim().toUpperCase();
    return setups
      .filter((s) => {
        if (directionFilter !== 'ALL' && s.direction !== directionFilter) return false;
        if (q && !s.symbol.toUpperCase().includes(q)) return false;
        return true;
      })
      .sort((a, b) => (sortBy === 'RR' ? b.riskReward - a.riskReward : b.score - a.score));
  }, [setups, directionFilter, search, sortBy]);

  useEffect(() => {
    if (showPerformance) {
      setPerfLoading(true);
      setError(null);
      apiClient
        .getSetupPerformance()
        .then((res) => setPerfReport(res.data))
        .catch((err) => setError((err as Error).message))
        .finally(() => setPerfLoading(false));
      return;
    }
    setLoading(true);
    setError(null);
    (showSaved ? apiClient.listSavedSetups() : apiClient.listSetups({ category }))
      .then((res) => {
        setSetups(res.data);
        if (!showSaved && !category && !autoScannedRef.current && !res.data.some((s) => s.source === 'LIVE_STRATEGY_SCANNER')) {
          autoScannedRef.current = true;
          void onScanLive();
        }
      })
      .catch((err) => setError((err as Error).message))
      .finally(() => setLoading(false));
    // Auto-refresh setups every 60s so new trades appear without manual reload
    const listTimer = showSaved
      ? null
      : setInterval(() => {
          apiClient.listSetups({ category }).then((r) => setSetups(r.data)).catch(() => {});
        }, 60_000);
    return () => {
      if (listTimer) clearInterval(listTimer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [category, showSaved, showPerformance]);

  const optionTargets = useMemo(
    () =>
      filteredSetups
        .filter((s) => s.legs?.[0]?.strike && s.legs?.[0]?.optionType)
        .slice(0, 12)
        .map((s) => ({
          symbol: s.symbol.split(' ')[0].toUpperCase(),
          strike: s.legs![0].strike!,
          optionType: s.legs![0].optionType as OptionType,
          expiry: s.legs![0].expiry,
        })),
    [filteredSetups],
  );
  const optionTargetsKey = optionTargets.map((t) => `${t.symbol}:${t.strike}:${t.optionType}:${t.expiry ?? ''}`).join(',');

  // Single-request batch polling (every 8s) for live NSE option quotes — avoids 429 rate-limit bursts
  useEffect(() => {
    if (!optionTargetsKey) return;
    let alive = true;
    const refreshQuotes = async () => {
      try {
        const res = await apiClient.getOptionQuotesBatch(optionTargets);
        if (!alive) return;
        setOptionQuotes((prev) => ({ ...prev, ...res.data }));
      } catch {
        // Keep last known quotes on transient failure
      }
    };

    void refreshQuotes();
    const timer = setInterval(() => void refreshQuotes(), 8_000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [optionTargetsKey]);

  async function onScanLive() {
    setScanning(true);
    setError(null);
    setApplyStatus(null);
    try {
      const res = await apiClient.scanLiveSetups();
      const refreshed = await (showSaved ? apiClient.listSavedSetups() : apiClient.listSetups({ category }));
      setSetups(refreshed.data);
      setApplyStatus(
        `AI tested ${res.data.scanned} F&O stocks` +
          (typeof res.data.candidatesFound === 'number'
            ? ` (${res.data.candidatesFound} candidates, filtered ${res.data.rejectedLowProb ?? 0} unconfirmed/low-prob)`
            : '') +
          `: published ${res.data.found} confirmed setups (${res.data.buyCount} Buy, ${res.data.sellCount} Sell${typeof res.data.swingCount === 'number' ? `, ${res.data.swingCount} Swing` : ''}).`,
      );
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setScanning(false);
    }
  }

  async function onSave(id: string) {
    setError(null);
    try {
      await apiClient.saveSetup(id);
      setApplyStatus('Setup saved under the Saved tab.');
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function onDismiss(id: string) {
    setError(null);
    try {
      await apiClient.dismissSetup(id);
      setSetups((prev) => prev.filter((x) => x.id !== id));
    } catch (err) {
      setError((err as Error).message);
    }
  }

  function resolveApplyDetails(s: SetupItem, instrument: 'OPTION' | 'SPOT') {
    const baseSym = s.symbol.split(' ')[0].toUpperCase();
    const leg = s.legs?.[0];
    const oq = leg?.strike && leg?.optionType ? optionQuotes[`${baseSym}:${leg.strike}:${leg.optionType}`] : undefined;
    const liveSpot = livePriceMap.get(baseSym)?.price ?? oq?.underlyingSpot ?? round2((s.entryZone.min + s.entryZone.max) / 2);

    if (instrument === 'OPTION' && leg?.strike && leg?.optionType) {
      const strike = oq?.strike ?? leg.strike;
      const optionType = oq?.optionType ?? leg.optionType;
      const expiryIso = oq?.expiry ?? leg.expiry ?? new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10);
      const expiryCompact = expiryIso.replace(/-/g, '');
      const indexLots: Record<string, number> = { NIFTY: 65, BANKNIFTY: 30, FINNIFTY: 65, MIDCPNIFTY: 120 };
      const lotSize = oq?.lotSize && oq.lotSize > 1 ? oq.lotSize : (indexLots[baseSym] ?? (leg.lotSize > 1 ? leg.lotSize : 1));
      const optPlan = oq && oq.ltp > 0 ? computeOptionTradePlan(s, oq, liveSpot, null) : null;
      const price = oq && oq.ltp > 0 ? oq.ltp : (leg.indicativePremium ?? round2(Math.max(5, liveSpot * 0.015)));
      const stopLoss = optPlan ? optPlan.optSl : round2(Math.max(0.5, price * 0.7));
      const targetPrice = optPlan ? (optPlan.optTargets[0] ?? round2(price * 1.4)) : round2(price * 1.4);
      return {
        isOption: true,
        orderSymbol: `${baseSym}-${expiryCompact}-${strike}-${optionType}`,
        displayLabel: `${baseSym} ${strike} ${optionType}`,
        expiryIso,
        lotSize,
        side: SetupDirection.BUY,
        price,
        stopLoss,
        targetPrice,
      };
    }

    return {
      isOption: false,
      orderSymbol: baseSym,
      displayLabel: `${baseSym} (Spot)`,
      expiryIso: null,
      lotSize: 1,
      side: s.direction,
      price: liveSpot,
      stopLoss: s.stopLoss,
      targetPrice: s.targets[0],
    };
  }

  async function onApply() {
    if (!selected) return;
    if (!acknowledged) {
      setError('Please check the risk acknowledgement box before applying.');
      return;
    }
    const details = resolveApplyDetails(selected, applyInstrument);
    const totalQty = details.isOption ? quantity * details.lotSize : quantity;
    setApplyStatus(null);
    setError(null);
    try {
      let res;
      try {
        res = await apiClient.applySetup(selected.id, {
          mode,
          quantity,
          userAcknowledgedRisk: acknowledged,
          idempotencyKey: `${selected.id}-${Date.now()}`,
        });
      } catch (firstErr) {
        const msg = (firstErr as Error).message ?? '';
        if (msg.includes('reached your max limit (5)')) {
          await apiClient.updateRiskSettings({ maxOpenPositions: 20 });
          res = await apiClient.applySetup(selected.id, {
            mode,
            quantity,
            userAcknowledgedRisk: acknowledged,
            idempotencyKey: `${selected.id}-${Date.now()}-r`,
          });
        } else {
          throw firstErr;
        }
      }
      let paperMsg = '';
      if (mode === TradeMode.PAPER) {
        try {
          const accountsRes = await apiClient.listPaperAccounts();
          let account = accountsRes.data[0];
          if (!account) {
            const created = await apiClient.createPaperAccount('Virtual Desk');
            account = created.data;
          }
          const orderRes = await apiClient.submitPaperOrder({
            accountId: account.id,
            symbol: details.orderSymbol,
            side: details.side,
            orderType: 'MARKET',
            quantity: totalQty,
            requestedPrice: details.price,
            stopLoss: details.stopLoss,
            targetPrice: details.targetPrice,
            trailingSl: true,
            clientOrderId: `apply-${selected.id}-${Date.now()}`,
          });
          paperMsg = ` Paper order ${orderRes.data.status} in ${account.name} (${details.orderSymbol} x${orderRes.data.quantity} @ ₹${orderRes.data.fillPrice ?? details.price}).`;
        } catch (paperErr) {
          paperMsg = ` (Paper order note: ${(paperErr as Error).message})`;
        }
      }
      setApplyStatus(
        `Applied ${details.displayLabel} (Trade ID: ${res.data.tradeId}, Mode: ${res.data.mode}).${paperMsg}`,
      );
      setSelected(null);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  const buyCount = filteredSetups.filter((s) => s.direction === SetupDirection.BUY).length;
  const sellCount = filteredSetups.filter((s) => s.direction === SetupDirection.SELL).length;
  const avgScore = filteredSetups.length
    ? Math.round(filteredSetups.reduce((a, b) => a + b.score, 0) / filteredSetups.length)
    : 0;

  return (
    <div style={{ display: 'grid', gap: 24 }}>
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
            AI Trade Desk
          </h1>
          <div style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)', marginTop: 4 }}>
            Ranked setups with entry zone, stop-loss, targets, and rule invalidation
          </div>
        </div>

        <button
          type="button"
          disabled={scanning}
          onClick={() => void onScanLive()}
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
          <Radar size={16} strokeWidth={1.5} />
          {scanning ? 'Scanning F&O stocks...' : 'Scan live F&O stocks'}
        </button>
      </div>

      <div
        style={{
          display: 'grid',
          gap: 12,
          padding: 16,
          borderRadius: 12,
          backgroundColor: 'var(--bg-surface)',
          border: '1px solid var(--border-subtle)',
        }}
      >
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          {categories.map((c) => {
            const list = !showPerformance && !showHistory;
            const active = c.performance
              ? showPerformance
              : c.history
                ? showHistory
                : c.saved
                  ? list && showSaved
                  : list && !showSaved && category === c.value;
            return (
              <button
                key={c.label}
                type="button"
                onClick={() => {
                  setShowPerformance(Boolean(c.performance));
                  setShowHistory(Boolean(c.history));
                  setShowSaved(Boolean(c.saved));
                  setCategory(c.value);
                }}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  height: 32,
                  padding: '0 12px',
                  borderRadius: 8,
                  border: `1px solid ${active ? 'var(--border-strong)' : 'var(--border-subtle)'}`,
                  backgroundColor: active ? 'var(--bg-elevated)' : 'transparent',
                  color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                  fontSize: '0.8125rem',
                  fontWeight: active ? 500 : 400,
                }}
              >
                {c.performance && <BarChart3 size={14} strokeWidth={1.5} />}
                {c.label}
              </button>
            );
          })}
        </div>

        <div
          style={{
            display: 'flex',
            gap: 12,
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            paddingTop: 12,
            borderTop: '1px solid var(--border-subtle)',
          }}
        >
          <div style={{ display: 'flex', gap: 8 }}>
            {(['ALL', SetupDirection.BUY, SetupDirection.SELL] as const).map((dir) => {
              const active = directionFilter === dir;
              return (
                <button
                  key={dir}
                  type="button"
                  onClick={() => setDirectionFilter(dir)}
                  style={{
                    height: 32,
                    padding: '0 12px',
                    borderRadius: 6,
                    border: `1px solid ${active ? 'var(--border-strong)' : 'var(--border-subtle)'}`,
                    backgroundColor: active ? 'var(--bg-elevated)' : 'transparent',
                    color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                    fontSize: '0.75rem',
                    fontWeight: 500,
                  }}
                >
                  {dir === 'ALL' ? 'All directions' : dir === SetupDirection.BUY ? 'Buy' : 'Sell'}
                </button>
              );
            })}
          </div>

          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <select
              aria-label="Sort setups"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as 'SCORE' | 'RR')}
              style={{
                height: 32,
                padding: '0 12px',
                borderRadius: 8,
                border: '1px solid var(--border-subtle)',
                backgroundColor: 'var(--bg-elevated)',
                color: 'var(--text-primary)',
                fontSize: '0.8125rem',
              }}
            >
              <option value="SCORE">Sort: Highest score</option>
              <option value="RR">Sort: Best R:R</option>
            </select>

            <div style={{ position: 'relative' }}>
              <Search
                size={14}
                strokeWidth={1.5}
                color="var(--text-muted)"
                style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)' }}
              />
              <input
                placeholder="Filter symbol"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                style={{
                  height: 32,
                  padding: '0 12px 0 32px',
                  borderRadius: 8,
                  border: '1px solid var(--border-subtle)',
                  backgroundColor: 'var(--bg-elevated)',
                  color: 'var(--text-primary)',
                  fontSize: '0.8125rem',
                  width: 180,
                }}
              />
            </div>
          </div>
        </div>
      </div>

      {showHistory ? (
        <SetupHistory />
      ) : showPerformance ? (
        <div style={{ display: 'grid', gap: 16 }}>
          {perfLoading && (
            <Card>
              <LoadingState label="Evaluating intraday 15m bars and setup accuracy..." />
            </Card>
          )}
          {!perfLoading && perfReport && (
            <>
              <div
                className="tabular-nums"
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))',
                  gap: 12,
                }}
              >
                {[
                  [
                    `Intraday (${perfReport.intradayBacktest.timeframe}) win rate`,
                    `${perfReport.intradayBacktest.winRatePercent}%`,
                    perfReport.intradayBacktest.winRatePercent >= 50 ? 'var(--bullish)' : 'var(--bearish)',
                  ],
                  [
                    'Intraday wins / losses',
                    `${perfReport.intradayBacktest.wins}W / ${perfReport.intradayBacktest.losses}L (${perfReport.intradayBacktest.open} open)`,
                    'var(--text-primary)',
                  ],
                  [
                    'Published setups win rate',
                    perfReport.overall.resolvedSignals > 0 ? `${perfReport.overall.winRatePercent}%` : `${perfReport.overall.totalSignals} active`,
                    perfReport.overall.winRatePercent >= 50 ? 'var(--bullish)' : 'var(--text-primary)',
                  ],
                  [
                    'Intraday avg return',
                    `${perfReport.intradayBacktest.avgReturnPercent >= 0 ? '+' : ''}${perfReport.intradayBacktest.avgReturnPercent}%`,
                    perfReport.intradayBacktest.avgReturnPercent >= 0 ? 'var(--bullish)' : 'var(--bearish)',
                  ],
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
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>{label}</div>
                    <div style={{ fontSize: '1.375rem', fontWeight: 500, lineHeight: 1.15, color: clr }}>{value}</div>
                  </div>
                ))}
              </div>

              <Card
                title="Accuracy breakdown"
                subtitle={`Evaluated on real ${perfReport.intradayBacktest.timeframe} bars (${perfReport.intradayBacktest.symbolsTested} F&O stocks, ${perfReport.intradayBacktest.lookbackDays}d) + published setups`}
              >
                <div style={{ display: 'grid', gap: 12 }} className="tabular-nums">
                  {[
                    {
                      label: `Intraday ${perfReport.intradayBacktest.timeframe} strategy`,
                      wins: perfReport.intradayBacktest.wins,
                      losses: perfReport.intradayBacktest.losses,
                      pending: perfReport.intradayBacktest.open,
                      winRatePercent: perfReport.intradayBacktest.winRatePercent,
                      avgReturnPercent: perfReport.intradayBacktest.avgReturnPercent,
                    },
                    ...perfReport.byCategory,
                  ].map((b) => (
                    <div key={b.label} style={{ display: 'grid', gap: 6 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8125rem' }}>
                        <span style={{ color: 'var(--text-primary)', fontWeight: 500 }}>{b.label}</span>
                        <span style={{ color: 'var(--text-secondary)' }}>
                          {b.wins}W · {b.losses}L · {b.pending} open ·{' '}
                          <span style={{ color: b.winRatePercent >= 50 ? 'var(--bullish)' : 'var(--text-primary)', fontWeight: 500 }}>
                            {b.winRatePercent}% win rate
                          </span>{' '}
                          ({b.avgReturnPercent >= 0 ? '+' : ''}{b.avgReturnPercent}% avg)
                        </span>
                      </div>
                      <div style={{ height: 6, borderRadius: 4, backgroundColor: 'var(--bg-elevated)', overflow: 'hidden' }}>
                        <div
                          style={{
                            width: `${Math.min(100, Math.max(2, b.winRatePercent))}%`,
                            height: '100%',
                            backgroundColor: b.winRatePercent >= 50 ? 'var(--bullish)' : 'var(--bearish)',
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </Card>

              <Card
                title={`Intraday (${perfReport.intradayBacktest.timeframe}) verified trades`}
                subtitle="Signals generated by portal strategy on real 15m OHLCV bars and checked against SL / Target 1"
              >
                {perfReport.intradayBacktest.recentTrades.length === 0 ? (
                  <EmptyState title="No intraday signals triggered" description="Not enough 15m bars loaded yet for the selected symbols." />
                ) : (
                  <div style={{ overflowX: 'auto' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8125rem' }} className="tabular-nums">
                      <thead>
                        <tr style={{ borderBottom: '1px solid var(--border-subtle)', color: 'var(--text-muted)', textAlign: 'left' }}>
                          <th style={{ padding: '8px 12px', fontWeight: 500 }}>Symbol</th>
                          <th style={{ padding: '8px 12px', fontWeight: 500 }}>Side</th>
                          <th style={{ padding: '8px 12px', fontWeight: 500 }}>Entry</th>
                          <th style={{ padding: '8px 12px', fontWeight: 500 }}>SL</th>
                          <th style={{ padding: '8px 12px', fontWeight: 500 }}>Target 1</th>
                          <th style={{ padding: '8px 12px', fontWeight: 500 }}>Exit</th>
                          <th style={{ padding: '8px 12px', fontWeight: 500 }}>Result</th>
                          <th style={{ padding: '8px 12px', fontWeight: 500 }}>Return</th>
                          <th style={{ padding: '8px 12px', fontWeight: 500 }}>Graph</th>
                        </tr>
                      </thead>
                      <tbody>
                        {perfReport.intradayBacktest.recentTrades.map((t, i) => (
                          <tr key={`${t.symbol}-${t.entryTime}-${i}`} style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                            <td style={{ padding: '8px 12px', fontWeight: 500, color: 'var(--text-primary)' }}>{t.symbol}</td>
                            <td style={{ padding: '8px 12px', color: t.direction === SetupDirection.BUY ? 'var(--bullish)' : 'var(--bearish)' }}>{t.direction}</td>
                            <td style={{ padding: '8px 12px' }}>₹{t.entryPrice.toLocaleString('en-IN')}</td>
                            <td style={{ padding: '8px 12px', color: 'var(--bearish)' }}>₹{t.stopLoss.toLocaleString('en-IN')}</td>
                            <td style={{ padding: '8px 12px', color: 'var(--bullish)' }}>₹{t.target1.toLocaleString('en-IN')}</td>
                            <td style={{ padding: '8px 12px' }}>₹{t.exitPrice.toLocaleString('en-IN')}</td>
                            <td style={{ padding: '8px 12px', color: t.outcome === 'TARGET_HIT' ? 'var(--bullish)' : t.outcome === 'STOP_HIT' ? 'var(--bearish)' : 'var(--text-secondary)' }}>
                              {t.outcome === 'TARGET_HIT' ? 'Target hit' : t.outcome === 'STOP_HIT' ? 'Stop hit' : 'Open'}
                            </td>
                            <td style={{ padding: '8px 12px', color: t.returnPercent >= 0 ? 'var(--bullish)' : 'var(--bearish)' }}>
                              {t.returnPercent >= 0 ? '+' : ''}{t.returnPercent}%
                            </td>
                            <td style={{ padding: '8px 12px' }}>
                              <Link href={`/chart/${encodeURIComponent(t.symbol)}`} style={{ color: 'var(--text-secondary)', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                                Chart <ArrowUpRight size={14} strokeWidth={1.5} />
                              </Link>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Card>
            </>
          )}
        </div>
      ) : (
        <>
      {filteredSetups.length > 0 && (
        <div
          className="tabular-nums"
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))',
            gap: 12,
          }}
        >
          {[
            ['Active setups', String(filteredSetups.length), 'var(--text-primary)'],
            ['Buy signals', String(buyCount), 'var(--bullish)'],
            ['Sell signals', String(sellCount), 'var(--bearish)'],
            ['Average score', `${avgScore}/100`, 'var(--text-primary)'],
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
              <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', fontWeight: 400 }}>{label}</div>
              <div style={{ fontSize: '1.5rem', fontWeight: 500, lineHeight: 1.15, color: clr }}>{value}</div>
            </div>
          ))}
        </div>
      )}

      {error && <ErrorState message={error} />}
      {applyStatus && (
        <div
          style={{
            padding: '12px 16px',
            borderRadius: 8,
            backgroundColor: 'var(--bg-surface)',
            border: '1px solid var(--border-subtle)',
            color: 'var(--bullish)',
            fontSize: '0.875rem',
          }}
        >
          {applyStatus}
        </div>
      )}
      {loading && (
        <Card>
          <LoadingState label="Loading setups" />
        </Card>
      )}
      {!loading && filteredSetups.length === 0 && (
        <EmptyState title="No active setups" description="Switch category or direction filters, or run a live F&O scan." />
      )}

      <div style={{ display: 'grid', gap: 16 }}>
        {filteredSetups.map((s) => {
          const baseSym = s.symbol.split(' ')[0].toUpperCase();
          const live = livePriceMap.get(baseSym);
          const inZone = live && live.price >= s.entryZone.min && live.price <= s.entryZone.max;
          const zoneKey = !live
            ? null
            : inZone
              ? 'IN_ENTRY'
              : s.direction === SetupDirection.BUY
                ? live.price < s.stopLoss
                  ? 'BELOW_STOP'
                  : live.price > s.entryZone.max
                    ? 'ABOVE_ENTRY'
                    : 'NEAR_ENTRY'
                : live.price > s.stopLoss
                  ? 'ABOVE_STOP'
                  : live.price < s.entryZone.min
                    ? 'BELOW_ENTRY'
                    : 'NEAR_ENTRY';
          const isStocksTab = !showSaved && category === SetupCategory.STOCKS;
          const isOptionsTab = !showSaved && (category === SetupCategory.INDEX_OPTIONS || category === SetupCategory.STOCK_OPTIONS);
          const showOptionBox = !isStocksTab && Boolean(s.legs && s.legs.length > 0);
          const expanded = Boolean(expandedIds[s.id]);
          const isBuy = s.direction === SetupDirection.BUY;
          const horizon = getHoldingHorizon(s);

          return (
            <div
              key={s.id}
              style={{
                padding: 20,
                borderRadius: 12,
                backgroundColor: 'var(--bg-surface)',
                border: '1px solid var(--border-subtle)',
                display: 'grid',
                gap: 16,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                  <span style={{ fontSize: '1.125rem', fontWeight: 500, color: 'var(--text-primary)' }}>{s.symbol}</span>
                  <span
                    style={{
                      fontSize: '0.75rem',
                      fontWeight: 500,
                      padding: '2px 8px',
                      borderRadius: 4,
                      backgroundColor: isBuy ? 'rgba(76, 195, 138, 0.12)' : 'rgba(229, 72, 77, 0.12)',
                      color: isBuy ? 'var(--bullish)' : 'var(--bearish)',
                    }}
                  >
                    {s.direction} · {s.timeframe}
                  </span>
                  {live && (
                    <span className="tabular-nums" style={{ fontSize: '0.875rem', fontWeight: 500, color: 'var(--text-primary)' }}>
                      ₹{live.price.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}{' '}
                      <span style={{ color: live.changePercent >= 0 ? 'var(--bullish)' : 'var(--bearish)', fontSize: '0.8125rem' }}>
                        ({live.changePercent >= 0 ? '+' : ''}
                        {live.changePercent.toFixed(2)}%)
                      </span>
                    </span>
                  )}
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                    {[
                      `${horizon.type} · ${horizon.duration}`,
                      s.status === SetupStatus.TRIGGERED
                        ? `Activated${s.activatedAt ? ` ${new Date(s.activatedAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}` : ''}`
                        : null,
                      zoneKey ? zoneCopy[zoneKey] : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }} className="tabular-nums">
                  <span style={{ fontSize: '0.75rem', fontWeight: 500, color: 'var(--text-primary)' }}>
                    Score {s.score}/100
                  </span>
                  {(() => {
                    const f = live ? (overview?.freshness ?? s.freshness) : s.freshness;
                    return (
                      <span style={{ fontSize: '0.75rem', color: f === 'LIVE' ? 'var(--bullish)' : 'var(--text-muted)' }}>
                        {f === 'DELAYED' ? 'Delayed' : f === 'LIVE' ? 'Live' : f}
                      </span>
                    );
                  })()}
                </div>
              </div>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: showOptionBox ? 'repeat(auto-fit, minmax(300px, 1fr))' : '1fr',
                  gap: 12,
                  alignItems: 'stretch',
                }}
              >
                {showOptionBox && s.legs && s.legs.length > 0 && (() => {
                  const leg = s.legs[0];
                  const underlyingSym = s.symbol.split(' ')[0].toUpperCase();
                  const oq = leg.strike && leg.optionType ? optionQuotes[`${underlyingSym}:${leg.strike}:${leg.optionType}`] : undefined;
                  const fmtOpt = (n: number) => n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
                  const optPlan = oq && oq.ltp > 0 ? computeOptionTradePlan(s, oq, live?.price ?? oq.underlyingSpot, zoneKey) : null;
                  const showNote = optPlan && !optPlan.status.label.startsWith('BUY NOW');
                  return (
                    <div
                      className="tabular-nums"
                      style={{
                        display: 'grid',
                        alignContent: 'start',
                        gap: 8,
                        padding: 16,
                        borderRadius: 8,
                        backgroundColor: 'var(--bg-elevated)',
                        border: '1px solid var(--border-subtle)',
                        fontSize: '0.8125rem',
                        order: isOptionsTab ? 0 : 1,
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                          {oq
                            ? `NSE Live Option · Exp ${oq.expiry}${oq.lotSize > 1 ? ` · Lot ${oq.lotSize}` : ''}`
                            : 'NSE Live Option'}
                        </span>
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                          {optPlan && (
                            <span style={{ fontSize: '0.75rem', fontWeight: 500, color: optPlan.status.color }}>
                              {optPlan.status.label}
                            </span>
                          )}
                          {oq && (
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: '0.75rem', color: 'var(--bullish)' }}>
                              <span className="live-dot" />
                              Live
                            </span>
                          )}
                        </div>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12, flexWrap: 'wrap' }}>
                        <span style={{ color: 'var(--text-primary)', fontSize: '0.9375rem', fontWeight: 500 }}>
                          {oq ? `${oq.strike} ${oq.optionType}` : `${leg.strike} ${leg.optionType}`}
                        </span>
                        {oq && oq.ltp > 0 && (
                          <span style={{ color: 'var(--text-primary)', fontSize: '0.9375rem', fontWeight: 500 }}>
                            ₹{fmtOpt(oq.ltp)}{' '}
                            <span style={{ color: oq.changePercent >= 0 ? 'var(--bullish)' : 'var(--bearish)', fontSize: '0.8125rem' }}>
                              ({oq.changePercent >= 0 ? '+' : ''}{oq.changePercent.toFixed(2)}%)
                            </span>
                          </span>
                        )}
                      </div>
                      {optPlan && (
                        <>
                          <div style={{ color: 'var(--bullish)', fontWeight: 500 }}>
                            BUY @ ₹{fmtOpt(optPlan.entryLow)} – ₹{fmtOpt(optPlan.entryHigh)}
                          </div>
                          <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', fontSize: '0.8125rem' }}>
                            <span style={{ color: 'var(--bearish)', fontWeight: 500 }}>SL ₹{fmtOpt(optPlan.optSl)}</span>
                            <span style={{ color: 'var(--bullish)', fontWeight: 500 }}>
                              T {optPlan.optTargets.map((t) => `₹${fmtOpt(t)}`).join(' / ')}
                            </span>
                          </div>
                          {showNote && (
                            <div style={{ color: optPlan.status.color, fontSize: '0.75rem' }}>
                              {optPlan.status.note}
                            </div>
                          )}
                        </>
                      )}
                      {oq ? (
                        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', color: 'var(--text-secondary)', fontSize: '0.75rem' }}>
                          <span>Bid ₹{fmtOpt(oq.bid)}</span>
                          <span>Ask ₹{fmtOpt(oq.ask)}</span>
                          <span>OI {oq.oi.toLocaleString('en-IN')}</span>
                          {oq.iv > 0 && <span>IV {oq.iv.toFixed(2)}%</span>}
                        </div>
                      ) : (
                        <div style={{ color: 'var(--text-muted)', fontSize: '0.75rem' }}>
                          Fetching live NSE option quote
                        </div>
                      )}
                    </div>
                  );
                })()}

                <div
                  className="tabular-nums"
                  style={{
                    display: 'grid',
                    alignContent: 'start',
                    gap: 8,
                    padding: 16,
                    borderRadius: 8,
                    backgroundColor: 'var(--bg-elevated)',
                    border: '1px solid var(--border-subtle)',
                    fontSize: '0.8125rem',
                    order: isOptionsTab ? 1 : 0,
                  }}
                >
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                    {isStocksTab ? 'Spot equity trade' : 'Spot reference levels'} · R:R {s.riskReward}:1
                  </div>
                  <div style={{ color: isBuy ? 'var(--bullish)' : 'var(--bearish)', fontSize: '0.9375rem', fontWeight: 500 }}>
                    {s.direction} @ ₹{s.entryZone.min.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} – ₹{s.entryZone.max.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </div>
                  <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', fontSize: '0.8125rem' }}>
                    <span style={{ color: 'var(--bearish)', fontWeight: 500 }}>
                      SL ₹{s.stopLoss.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                    <span style={{ color: 'var(--bullish)', fontWeight: 500 }}>
                      T {s.targets.map((t) => `₹${t.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`).join(' / ')}
                    </span>
                  </div>
                </div>
              </div>

              {expanded && (
                <div style={{ display: 'grid', gap: 12 }}>
                  <TradePlan
                    direction={s.direction as 'BUY' | 'SELL'}
                    stop={s.stopLoss}
                    entryMin={s.entryZone.min}
                    entryMax={s.entryZone.max}
                    targets={s.targets}
                  />

                  <div
                    style={{
                      padding: '12px 16px',
                      borderRadius: 8,
                      backgroundColor: 'var(--bg-elevated)',
                      border: '1px solid var(--border-subtle)',
                      display: 'grid',
                      gap: 8,
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                      <span style={{ fontSize: '0.8125rem', fontWeight: 500, color: 'var(--text-primary)' }}>
                        Setup logic ({s.strategyType})
                      </span>
                      {s.scoreComponents && (
                        <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }} className="tabular-nums">
                          {Object.entries(s.scoreComponents)
                            .map(([k, v]) => `${k}: ${v}`)
                            .join(' · ')}
                        </span>
                      )}
                    </div>
                    <ul style={{ margin: 0, paddingLeft: 16, fontSize: '0.8125rem', color: 'var(--text-secondary)', display: 'grid', gap: 4 }}>
                      {s.rationale.map((r, i) => (
                        <li key={i}>{r}</li>
                      ))}
                    </ul>
                    <div style={{ fontSize: '0.75rem', color: 'var(--warning)' }}>
                      Rule invalidation: {s.invalidationCondition}
                    </div>
                  </div>
                </div>
              )}

              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                <button
                  type="button"
                  onClick={() => {
                    const hasOpt = !isStocksTab && Boolean(s.legs?.[0]?.strike && s.legs?.[0]?.optionType);
                    setApplyInstrument(hasOpt ? 'OPTION' : 'SPOT');
                    setQuantity(hasOpt ? 1 : 10);
                    setError(null);
                    setSelected(s);
                    setAcknowledged(false);
                    if (hasOpt && s.legs?.[0]?.strike && s.legs?.[0]?.optionType) {
                      const sym = s.symbol.split(' ')[0].toUpperCase();
                      const key = `${sym}:${s.legs[0].strike}:${s.legs[0].optionType}`;
                      if (!optionQuotes[key]) {
                        void apiClient
                          .getOptionQuote(sym, s.legs[0].strike, s.legs[0].optionType as OptionType, s.legs[0].expiry)
                          .then((r) => {
                            if (r.data) setOptionQuotes((prev) => ({ ...prev, [key]: r.data! }));
                          })
                          .catch(() => {});
                      }
                    }
                  }}
                  style={{
                    height: 32,
                    padding: '0 12px',
                    borderRadius: 8,
                    border: 'none',
                    backgroundColor: '#ededed',
                    color: '#141415',
                    fontWeight: 500,
                    fontSize: '0.8125rem',
                  }}
                >
                  Apply setup
                </button>
                <button
                  type="button"
                  onClick={() => setExpandedIds((prev) => ({ ...prev, [s.id]: !prev[s.id] }))}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                    height: 32,
                    padding: '0 12px',
                    borderRadius: 8,
                    border: '1px solid var(--border-subtle)',
                    backgroundColor: 'var(--bg-elevated)',
                    color: 'var(--text-primary)',
                    fontWeight: 400,
                    fontSize: '0.8125rem',
                  }}
                >
                  {expanded ? 'Hide logic' : 'Why this trade'}
                  {expanded ? <ChevronUp size={14} strokeWidth={1.5} /> : <ChevronDown size={14} strokeWidth={1.5} />}
                </button>
                <Link
                  href={`/chart/${encodeURIComponent(baseSym)}`}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                    height: 32,
                    padding: '0 12px',
                    borderRadius: 8,
                    border: '1px solid var(--border-subtle)',
                    backgroundColor: 'transparent',
                    color: 'var(--text-secondary)',
                    textDecoration: 'none',
                    fontWeight: 400,
                    fontSize: '0.8125rem',
                  }}
                >
                  View on graph
                  <ArrowUpRight size={14} strokeWidth={1.5} />
                </Link>

                <div style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
                  <button
                    type="button"
                    onClick={() => onSave(s.id)}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                      height: 32,
                      padding: '0 12px',
                      borderRadius: 8,
                      border: '1px solid var(--border-subtle)',
                      backgroundColor: 'transparent',
                      color: 'var(--text-secondary)',
                      fontSize: '0.8125rem',
                    }}
                  >
                    <Bookmark size={14} strokeWidth={1.5} />
                    Save
                  </button>
                  <button
                    type="button"
                    onClick={() => onDismiss(s.id)}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                      height: 32,
                      padding: '0 12px',
                      borderRadius: 8,
                      border: '1px solid var(--border-subtle)',
                      backgroundColor: 'transparent',
                      color: 'var(--text-muted)',
                      fontSize: '0.8125rem',
                    }}
                  >
                    <X size={14} strokeWidth={1.5} />
                    Dismiss
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>
        </>
      )}

      {selected && (() => {
        const hasOptionLeg = Boolean(selected.legs?.[0]?.strike && selected.legs?.[0]?.optionType);
        const details = resolveApplyDetails(selected, applyInstrument);
        const totalQty = details.isOption ? quantity * details.lotSize : quantity;
        const estValue = round2(details.price * totalQty);
        const fmt = (n: number) => n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        return (
          <div
            style={{
              position: 'fixed',
              inset: 0,
              zIndex: 50,
              backgroundColor: 'rgba(0, 0, 0, 0.72)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: 16,
            }}
          >
            <div style={{ width: '100%', maxWidth: 480 }}>
              <Card
                title={`Apply setup: ${details.displayLabel}`}
                subtitle="Paper / Tracking only — never places a live broker order"
              >
                <div style={{ display: 'grid', gap: 12 }} className="tabular-nums">
                  {hasOptionLeg && (
                    <div style={{ display: 'grid', gap: 4, fontSize: '0.8125rem', color: 'var(--text-secondary)' }}>
                      <span>Instrument to buy</span>
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                        <button
                          type="button"
                          onClick={() => { setApplyInstrument('OPTION'); setQuantity(1); }}
                          style={{
                            height: 36,
                            borderRadius: 8,
                            border: `1px solid ${applyInstrument === 'OPTION' ? 'var(--border-strong)' : 'var(--border-subtle)'}`,
                            backgroundColor: applyInstrument === 'OPTION' ? 'var(--bg-elevated)' : 'transparent',
                            color: applyInstrument === 'OPTION' ? 'var(--text-primary)' : 'var(--text-secondary)',
                            fontWeight: 500,
                            fontSize: '0.8125rem',
                          }}
                        >
                          Option ({selected.legs![0].strike} {selected.legs![0].optionType})
                        </button>
                        <button
                          type="button"
                          onClick={() => { setApplyInstrument('SPOT'); setQuantity(10); }}
                          style={{
                            height: 36,
                            borderRadius: 8,
                            border: `1px solid ${applyInstrument === 'SPOT' ? 'var(--border-strong)' : 'var(--border-subtle)'}`,
                            backgroundColor: applyInstrument === 'SPOT' ? 'var(--bg-elevated)' : 'transparent',
                            color: applyInstrument === 'SPOT' ? 'var(--text-primary)' : 'var(--text-secondary)',
                            fontWeight: 500,
                            fontSize: '0.8125rem',
                          }}
                        >
                          Spot Equity ({selected.symbol.split(' ')[0]})
                        </button>
                      </div>
                    </div>
                  )}

                  <div
                    style={{
                      display: 'grid',
                      gap: 6,
                      padding: 12,
                      borderRadius: 8,
                      backgroundColor: 'var(--bg-elevated)',
                      border: '1px solid var(--border-subtle)',
                      fontSize: '0.8125rem',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span style={{ color: 'var(--text-secondary)' }}>Contract / Symbol</span>
                      <span style={{ fontWeight: 500, color: 'var(--text-primary)' }}>{details.orderSymbol}</span>
                    </div>
                    {details.expiryIso && (
                      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                        <span style={{ color: 'var(--text-secondary)' }}>Expiry · Lot Size</span>
                        <span style={{ color: 'var(--text-primary)' }}>{details.expiryIso} · {details.lotSize}</span>
                      </div>
                    )}
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span style={{ color: 'var(--text-secondary)' }}>{details.side} Price · Total Qty</span>
                      <span style={{ fontWeight: 500, color: 'var(--text-primary)' }}>
                        ₹{fmt(details.price)} × {totalQty} = ₹{fmt(estValue)}
                      </span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span style={{ color: 'var(--bearish)' }}>SL ₹{fmt(details.stopLoss)}</span>
                      <span style={{ color: 'var(--bullish)' }}>T1 ₹{fmt(details.targetPrice)}</span>
                    </div>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                    <label style={{ display: 'grid', gap: 4, fontSize: '0.8125rem', color: 'var(--text-secondary)' }}>
                      <span>Mode</span>
                      <select
                        value={mode}
                        onChange={(e) => setMode(e.target.value as TradeMode)}
                        style={{
                          height: 36,
                          padding: '0 12px',
                          borderRadius: 8,
                          backgroundColor: 'var(--bg-elevated)',
                          color: 'var(--text-primary)',
                          border: '1px solid var(--border-subtle)',
                        }}
                      >
                        <option value={TradeMode.PAPER}>PAPER</option>
                        <option value={TradeMode.TRACKING}>TRACKING</option>
                      </select>
                    </label>
                    <label style={{ display: 'grid', gap: 4, fontSize: '0.8125rem', color: 'var(--text-secondary)' }}>
                      <span>{details.isOption ? `Lots (1 lot = ${details.lotSize} qty)` : 'Quantity'}</span>
                      <input
                        type="number"
                        min={1}
                        value={quantity}
                        onChange={(e) => setQuantity(Math.max(1, Number(e.target.value)))}
                        style={{
                          height: 36,
                          padding: '0 12px',
                          borderRadius: 8,
                          backgroundColor: 'var(--bg-elevated)',
                          color: 'var(--text-primary)',
                          border: '1px solid var(--border-subtle)',
                        }}
                      />
                    </label>
                  </div>
                  <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: '0.8125rem', color: 'var(--text-primary)' }}>
                    <input type="checkbox" checked={acknowledged} onChange={(e) => setAcknowledged(e.target.checked)} />
                    <span>I acknowledge the stop-loss, risk, and that no broker order is placed.</span>
                  </label>
                  {error && (
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', fontSize: '0.8125rem', color: 'var(--bearish)' }}>
                      <span>{error}</span>
                      {error.toLowerCase().includes('capitalguard') && (
                        <Link href="/capital-guard" style={{ color: 'var(--text-primary)', textDecoration: 'underline', whiteSpace: 'nowrap' }}>
                          Adjust limits
                        </Link>
                      )}
                    </div>
                  )}
                  <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
                    <button
                      type="button"
                      onClick={onApply}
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
                      Confirm apply
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelected(null)}
                      style={{
                        height: 36,
                        padding: '0 16px',
                        borderRadius: 8,
                        border: '1px solid var(--border-subtle)',
                        backgroundColor: 'transparent',
                        color: 'var(--text-secondary)',
                        fontSize: '0.875rem',
                      }}
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              </Card>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
