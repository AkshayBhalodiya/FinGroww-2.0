'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ArrowLeft, Camera, Layers, ShieldCheck, TrendingDown, TrendingUp, Wallet } from 'lucide-react';
import { CandleInterval, MarketCandleDto, SetupDirection, SetupItem } from '@atp/types';
import { colors } from '@atp/ui-tokens';
import { Card } from '../../../components/ui/Primitives';
import { CandlestickChart, ChartSetupOverlay } from '../../../components/ui/CandlestickChart';
import { PriceAlertForm } from '../../../components/PriceAlertForm';
import { useLiveMarket } from '../../../components/AppShell';
import { apiClient, submitOrderWithConfirm } from '../../../lib/api';

const INTERVAL_MS: Record<CandleInterval, number> = {
  [CandleInterval.M1]: 60_000,
  [CandleInterval.M5]: 5 * 60_000,
  [CandleInterval.M15]: 15 * 60_000,
  [CandleInterval.H1]: 60 * 60_000,
  [CandleInterval.D1]: 24 * 60 * 60_000,
};

const INTERVAL_LOOKBACK_DAYS: Record<CandleInterval, number> = {
  [CandleInterval.M1]: 1,
  [CandleInterval.M5]: 3,
  [CandleInterval.M15]: 5,
  [CandleInterval.H1]: 20,
  [CandleInterval.D1]: 180,
};

function toHeikinAshi(candles: MarketCandleDto[]): MarketCandleDto[] {
  if (candles.length === 0) return [];
  const out: MarketCandleDto[] = [];
  for (let i = 0; i < candles.length; i += 1) {
    const c = candles[i];
    const haClose = Number(((c.open + c.high + c.low + c.close) / 4).toFixed(2));
    const haOpen =
      i === 0
        ? Number(((c.open + c.close) / 2).toFixed(2))
        : Number(((out[i - 1].open + out[i - 1].close) / 2).toFixed(2));
    const haHigh = Math.max(c.high, haOpen, haClose);
    const haLow = Math.min(c.low, haOpen, haClose);
    out.push({ ...c, open: haOpen, high: haHigh, low: haLow, close: haClose });
  }
  return out;
}

function calcEma(values: number[], period: number): number | null {
  if (values.length < period) return null;
  const k = 2 / (period + 1);
  let ema = values.slice(0, period).reduce((a, b) => a + b, 0) / period;
  for (let i = period; i < values.length; i += 1) {
    ema = values[i] * k + ema * (1 - k);
  }
  return ema;
}

function calcVwap(candles: MarketCandleDto[]): number | null {
  let pv = 0;
  let vol = 0;
  for (const c of candles) {
    const v = Math.max(1, c.volume ?? 0);
    const typical = (c.high + c.low + c.close) / 3;
    pv += typical * v;
    vol += v;
  }
  return vol > 0 ? pv / vol : null;
}

export default function SymbolChartPage() {
  const params = useParams<{ symbol: string }>();
  const rawSymbol = decodeURIComponent(params?.symbol ?? 'NIFTY').toUpperCase();
  const { overview } = useLiveMarket();

  const [interval, setInterval] = useState<CandleInterval>(CandleInterval.D1);
  const [chartMode, setChartMode] = useState<'CANDLES' | 'HEIKIN_ASHI'>('CANDLES');
  const [candles, setCandles] = useState<MarketCandleDto[]>([]);
  const [meta, setMeta] = useState('Loading real OHLCV candles...');
  const [instrumentName, setInstrumentName] = useState<string>(rawSymbol);
  const [activeSetup, setActiveSetup] = useState<SetupItem | null>(null);
  const [showSetupLines, setShowSetupLines] = useState(true);
  const [ticketSide, setTicketSide] = useState<SetupDirection>(SetupDirection.BUY);
  const [ticketQty, setTicketQty] = useState(1);
  const [ticketSl, setTicketSl] = useState('');
  const [ticketTarget, setTicketTarget] = useState('');
  const [ticketMsg, setTicketMsg] = useState<string | null>(null);

  const displayCandles = useMemo(
    () => (chartMode === 'HEIKIN_ASHI' ? toHeikinAshi(candles) : candles),
    [candles, chartMode],
  );

  function exportChartPng() {
    const canvas = document.querySelector('canvas');
    if (!canvas) return;
    const url = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = `${rawSymbol}-${interval}-${chartMode.toLowerCase()}.png`;
    a.click();
  }

  useEffect(() => {
    let cancelled = false;
    apiClient
      .listSetups()
      .then((res) => {
        if (cancelled) return;
        const found = res.data.find((s) => s.symbol.split(' ')[0].toUpperCase() === rawSymbol) ?? null;
        setActiveSetup(found);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [rawSymbol]);

  const setupOverlay: ChartSetupOverlay | null =
    activeSetup && showSetupLines
      ? {
          direction: activeSetup.direction as 'BUY' | 'SELL',
          entryMin: activeSetup.entryZone.min,
          entryMax: activeSetup.entryZone.max,
          stopLoss: activeSetup.stopLoss,
          targets: activeSetup.targets,
        }
      : null;

  const liveIndex = overview?.indices.find((i) => i.symbol === rawSymbol);
  const liveStock = overview?.stocks?.find((s) => s.symbol === rawSymbol);
  const livePrice = liveIndex?.lastPrice ?? liveStock?.lastPrice;
  const livePct = liveIndex?.changePercent ?? liveStock?.changePercent;

  useEffect(() => {
    let cancelled = false;
    setMeta('Loading real OHLCV candles...');
    (async () => {
      try {
        const searchRes = await apiClient.searchInstruments(rawSymbol);
        const match =
          searchRes.data.find((item) => item.symbol.toUpperCase() === rawSymbol) ?? searchRes.data[0];
        if (!match) {
          if (!cancelled) {
            setCandles([]);
            setMeta(`No instrument found for ${rawSymbol}`);
          }
          return;
        }
        if (!cancelled) setInstrumentName(match.name);
        const stepMs = INTERVAL_MS[interval];
        const toMs = Math.floor(Date.now() / stepMs) * stepMs;
        const fromMs = toMs - INTERVAL_LOOKBACK_DAYS[interval] * 24 * 60 * 60_000;
        const res = await apiClient.getInstrumentCandles(match.id, interval, {
          from: new Date(fromMs).toISOString(),
          to: new Date(toMs).toISOString(),
        });
        if (!cancelled) {
          setCandles(res.data.candles);
          setMeta(`${res.data.source} • ${res.data.label} • ${res.data.candles.length} bars`);
        }
      } catch (err) {
        if (!cancelled) {
          setCandles([]);
          setMeta((err as Error).message);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [rawSymbol, interval]);

  return (
    <div style={{ display: 'grid', gap: 18 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div style={{ display: 'grid', gap: 4 }}>
          <Link
            href="/"
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: '#60a5fa', textDecoration: 'none', fontSize: '0.84rem', fontWeight: 600 }}
          >
            <ArrowLeft size={14} />
            Back to Market Overview
          </Link>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 12, flexWrap: 'wrap' }}>
            <h1 style={{ margin: 0, fontSize: '1.55rem' }}>{rawSymbol} — Real Candlestick Chart</h1>
            <span style={{ color: colors.textSecondary, fontSize: '0.9rem' }}>{instrumentName}</span>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
          {typeof livePrice === 'number' && (
            <div className="tabular-nums" style={{ textAlign: 'right' }}>
              <div style={{ fontSize: '1.35rem', fontWeight: 800 }}>₹{livePrice.toLocaleString('en-IN')}</div>
              {typeof livePct === 'number' && (
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: '0.82rem', fontWeight: 600, color: livePct >= 0 ? colors.bullish : colors.bearish }}>
                  {livePct >= 0 ? <TrendingUp size={13} /> : <TrendingDown size={13} />}
                  {livePct >= 0 ? '+' : ''}{livePct}%
                </div>
              )}
            </div>
          )}
          <Link
            href={`/paper-trading?symbol=${encodeURIComponent(rawSymbol)}`}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 14px', borderRadius: 8, backgroundColor: colors.brandPrimary, color: '#fff', textDecoration: 'none', fontSize: '0.84rem', fontWeight: 600 }}
          >
            <Wallet size={14} />
            Paper Trade
          </Link>
          <Link
            href="/capital-guard"
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 14px', borderRadius: 8, border: `1px solid ${colors.borderSubtle}`, color: colors.textPrimary, textDecoration: 'none', fontSize: '0.84rem', fontWeight: 600 }}
          >
            <ShieldCheck size={14} />
            Size Risk
          </Link>
        </div>
      </div>

      <Card title={`${rawSymbol} OHLCV · Charts PRO`} subtitle={meta}>
        {overview && (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }} className="tabular-nums">
            {overview.indices.slice(0, 5).map((idx) => (
              <Link
                key={idx.symbol}
                href={`/chart/${encodeURIComponent(idx.symbol)}`}
                style={{
                  padding: '4px 10px',
                  borderRadius: 6,
                  border: `1px solid ${idx.symbol === rawSymbol ? 'var(--border-strong)' : 'var(--border-subtle)'}`,
                  backgroundColor: idx.symbol === rawSymbol ? 'var(--bg-elevated)' : 'transparent',
                  color: 'var(--text-primary)',
                  textDecoration: 'none',
                  fontSize: '0.75rem',
                  display: 'inline-flex',
                  gap: 6,
                }}
              >
                <span style={{ fontWeight: 500 }}>{idx.symbol}</span>
                <span>{idx.lastPrice.toLocaleString('en-IN', { maximumFractionDigits: 0 })}</span>
                <span style={{ color: idx.changePercent >= 0 ? 'var(--bullish)' : 'var(--bearish)' }}>
                  {idx.changePercent >= 0 ? '+' : ''}{idx.changePercent.toFixed(1)}%
                </span>
              </Link>
            ))}
          </div>
        )}
        <PriceAlertForm symbol={rawSymbol} price={livePrice} />
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 12, flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {[CandleInterval.M1, CandleInterval.M5, CandleInterval.M15, CandleInterval.H1, CandleInterval.D1].map((tf) => (
              <button
                key={tf}
                type="button"
                onClick={() => setInterval(tf)}
                style={{
                  padding: '6px 12px',
                  borderRadius: 6,
                  border: `1px solid ${interval === tf ? 'var(--border-strong)' : 'var(--border-subtle)'}`,
                  backgroundColor: interval === tf ? 'var(--bg-elevated)' : 'transparent',
                  color: interval === tf ? 'var(--text-primary)' : 'var(--text-secondary)',
                  fontSize: '0.8rem',
                  fontWeight: 500,
                  cursor: 'pointer',
                }}
              >
                {tf}
              </button>
            ))}
          </div>

          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
            {(['CANDLES', 'HEIKIN_ASHI'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setChartMode(mode)}
                style={{
                  padding: '6px 10px',
                  borderRadius: 6,
                  border: `1px solid ${chartMode === mode ? 'var(--border-strong)' : 'var(--border-subtle)'}`,
                  backgroundColor: chartMode === mode ? 'var(--bg-elevated)' : 'transparent',
                  color: chartMode === mode ? 'var(--text-primary)' : 'var(--text-secondary)',
                  fontSize: '0.75rem',
                  fontWeight: 500,
                }}
              >
                {mode === 'CANDLES' ? 'Candles' : 'Heikin-Ashi'}
              </button>
            ))}
            <button
              type="button"
              onClick={exportChartPng}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                padding: '6px 10px',
                borderRadius: 6,
                border: '1px solid var(--border-subtle)',
                backgroundColor: 'transparent',
                color: 'var(--text-secondary)',
                fontSize: '0.75rem',
                fontWeight: 500,
              }}
            >
              <Camera size={12} strokeWidth={1.5} /> Export PNG
            </button>
            <Link
              href={`/options?symbol=${encodeURIComponent(rawSymbol === 'BANKNIFTY' || rawSymbol === 'NIFTY' ? rawSymbol : 'NIFTY')}`}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                padding: '6px 10px',
                borderRadius: 6,
                border: '1px solid var(--border-subtle)',
                color: 'var(--text-secondary)',
                fontSize: '0.75rem',
                fontWeight: 500,
                textDecoration: 'none',
              }}
            >
              <Layers size={12} strokeWidth={1.5} /> Strike Jump
            </Link>
            {activeSetup && (
              <button
                type="button"
                onClick={() => setShowSetupLines((v) => !v)}
                style={{
                  padding: '6px 12px',
                  borderRadius: 6,
                  border: `1px solid ${showSetupLines ? 'var(--border-strong)' : 'var(--border-subtle)'}`,
                  backgroundColor: showSetupLines ? 'var(--bg-elevated)' : 'transparent',
                  color: 'var(--text-primary)',
                  fontSize: '0.75rem',
                  fontWeight: 500,
                }}
              >
                {showSetupLines ? 'Hide setup levels' : 'Show setup levels'}
              </button>
            )}
          </div>
        </div>

        {activeSetup && showSetupLines && (
          <div
            className="tabular-nums"
            style={{
              display: 'flex',
              gap: 16,
              flexWrap: 'wrap',
              alignItems: 'center',
              padding: '8px 12px',
              marginBottom: 12,
              borderRadius: 8,
              backgroundColor: 'var(--bg-elevated)',
              border: '1px solid var(--border-subtle)',
              fontSize: '0.8125rem',
            }}
          >
            <span style={{ color: activeSetup.direction === 'BUY' ? 'var(--bullish)' : 'var(--bearish)', fontWeight: 500 }}>
              {activeSetup.direction} Setup ({activeSetup.score}/100)
            </span>
            <span style={{ color: '#60a5fa' }}>
              Entry ₹{activeSetup.entryZone.min.toLocaleString('en-IN')}–₹{activeSetup.entryZone.max.toLocaleString('en-IN')}
            </span>
            <span style={{ color: 'var(--bearish)' }}>SL ₹{activeSetup.stopLoss.toLocaleString('en-IN')}</span>
            <span style={{ color: 'var(--bullish)' }}>
              Targets {activeSetup.targets.map((t) => `₹${t.toLocaleString('en-IN')}`).join(' / ')}
            </span>
          </div>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 280px', gap: 16, alignItems: 'start' }}>
          <CandlestickChart candles={displayCandles} height={460} setupOverlay={setupOverlay} />

          <div
            className="tabular-nums"
            style={{
              padding: 16,
              borderRadius: 12,
              backgroundColor: 'var(--bg-elevated)',
              border: '1px solid var(--border-subtle)',
              display: 'grid',
              gap: 10,
              fontSize: '0.8125rem',
            }}
          >
            <div style={{ fontWeight: 500, fontSize: '0.9375rem' }}>Quick Paper Ticket</div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
              {[SetupDirection.BUY, SetupDirection.SELL].map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setTicketSide(s)}
                  style={{
                    height: 32,
                    borderRadius: 6,
                    border: `1px solid ${ticketSide === s ? 'var(--border-strong)' : 'var(--border-subtle)'}`,
                    backgroundColor: ticketSide === s ? (s === SetupDirection.BUY ? 'rgba(76,195,138,0.16)' : 'rgba(229,72,77,0.16)') : 'transparent',
                    color: s === SetupDirection.BUY ? 'var(--bullish)' : 'var(--bearish)',
                    fontWeight: 500,
                  }}
                >
                  {s}
                </button>
              ))}
            </div>
            <label style={{ display: 'grid', gap: 4, color: 'var(--text-secondary)' }}>
              <span>Qty</span>
              <input
                type="number"
                min={1}
                value={ticketQty}
                onChange={(e) => setTicketQty(Math.max(1, Number(e.target.value)))}
                style={{ height: 32, padding: '0 10px', borderRadius: 6, backgroundColor: 'var(--bg-surface)', color: 'var(--text-primary)', border: '1px solid var(--border-subtle)' }}
              />
            </label>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <label style={{ display: 'grid', gap: 4, color: 'var(--text-secondary)' }}>
                <span>SL (opt)</span>
                <input
                  type="number"
                  placeholder="0"
                  value={ticketSl}
                  onChange={(e) => setTicketSl(e.target.value)}
                  style={{ height: 32, padding: '0 10px', borderRadius: 6, backgroundColor: 'var(--bg-surface)', color: 'var(--text-primary)', border: '1px solid var(--border-subtle)' }}
                />
              </label>
              <label style={{ display: 'grid', gap: 4, color: 'var(--text-secondary)' }}>
                <span>Target (opt)</span>
                <input
                  type="number"
                  placeholder="0"
                  value={ticketTarget}
                  onChange={(e) => setTicketTarget(e.target.value)}
                  style={{ height: 32, padding: '0 10px', borderRadius: 6, backgroundColor: 'var(--bg-surface)', color: 'var(--text-primary)', border: '1px solid var(--border-subtle)' }}
                />
              </label>
            </div>
            {ticketMsg && <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>{ticketMsg}</div>}
            <button
              type="button"
              onClick={async () => {
                setTicketMsg(null);
                try {
                  const accRes = await apiClient.listPaperAccounts();
                  let acc = accRes.data[0];
                  if (!acc) acc = (await apiClient.createPaperAccount('Virtual Desk', 100000)).data;
                  const ref = livePrice ?? candles[candles.length - 1]?.close ?? 100;
                  const res = await submitOrderWithConfirm({
                    accountId: acc.id,
                    symbol: rawSymbol,
                    side: ticketSide,
                    orderType: 'MARKET',
                    quantity: ticketQty,
                    requestedPrice: ref,
                    stopLoss: Number(ticketSl) > 0 ? Number(ticketSl) : undefined,
                    targetPrice: Number(ticketTarget) > 0 ? Number(ticketTarget) : undefined,
                    trailingSl: Number(ticketSl) > 0,
                    clientOrderId: `chart-${rawSymbol}-${Date.now()}`,
                  });
                  setTicketMsg(`Order ${res.data.status} @ ₹${res.data.fillPrice ?? ref}`);
                } catch (err) {
                  setTicketMsg((err as Error).message);
                }
              }}
              style={{
                height: 36,
                borderRadius: 8,
                border: 'none',
                backgroundColor: '#ededed',
                color: '#141415',
                fontWeight: 500,
              }}
            >
              Place Paper {ticketSide}
            </button>
          </div>
        </div>

        {candles.length >= 20 && (() => {
          const closes = candles.map((c) => c.close);
          const last = closes[closes.length - 1];
          const sma20 = closes.slice(-20).reduce((a, b) => a + b, 0) / 20;
          const ema9 = calcEma(closes, 9);
          const ema21 = calcEma(closes, 21);
          const vwap = calcVwap(candles.slice(-20));
          const prevHigh = Math.max(...candles.slice(-20, -1).map((c) => c.high));
          const prevLow = Math.min(...candles.slice(-20, -1).map((c) => c.low));
          const lenses = [
            { name: 'Trend (SMA20)', val: last >= sma20 ? 'BULL' : 'BEAR' },
            { name: 'EMA 9 / 21', val: ema9 !== null && ema21 !== null ? `₹${ema9.toFixed(1)} / ₹${ema21.toFixed(1)}` : '—' },
            { name: 'VWAP (20-bar)', val: vwap !== null ? `₹${vwap.toFixed(2)}` : '—' },
            { name: 'Structure (20-bar)', val: last > prevHigh ? 'BREAKOUT' : last < prevLow ? 'BREAKDOWN' : 'RANGE' },
            { name: 'Momentum', val: last >= closes[Math.max(0, closes.length - 5)] ? 'BULL' : 'BEAR' },
            { name: 'Setup Signal', val: activeSetup ? `${activeSetup.direction} (${activeSetup.score})` : 'NEUTRAL' },
          ];
          return (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10, marginTop: 14 }} className="tabular-nums">
              {lenses.map((l) => (
                <div key={l.name} style={{ padding: 10, borderRadius: 8, backgroundColor: 'var(--bg-elevated)', border: '1px solid var(--border-subtle)', fontSize: '0.8125rem' }}>
                  <div style={{ color: 'var(--text-secondary)', fontSize: '0.75rem' }}>{l.name}</div>
                  <div style={{ fontWeight: 500, marginTop: 2, color: l.val.includes('BULL') || l.val.includes('BUY') || l.val === 'BREAKOUT' ? 'var(--bullish)' : l.val.includes('BEAR') || l.val.includes('SELL') || l.val === 'BREAKDOWN' ? 'var(--bearish)' : 'var(--text-primary)' }}>
                    {l.val}
                  </div>
                </div>
              ))}
            </div>
          );
        })()}
      </Card>
    </div>
  );
}
