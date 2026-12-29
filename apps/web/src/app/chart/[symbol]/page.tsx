'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ArrowLeft, ShieldCheck, TrendingDown, TrendingUp, Wallet } from 'lucide-react';
import { CandleInterval, MarketCandleDto, SetupItem } from '@atp/types';
import { colors } from '@atp/ui-tokens';
import { Card } from '../../../components/ui/Primitives';
import { CandlestickChart, ChartSetupOverlay } from '../../../components/ui/CandlestickChart';
import { PriceAlertForm } from '../../../components/PriceAlertForm';
import { useLiveMarket } from '../../../components/AppShell';
import { apiClient } from '../../../lib/api';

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

export default function SymbolChartPage() {
  const params = useParams<{ symbol: string }>();
  const rawSymbol = decodeURIComponent(params?.symbol ?? 'NIFTY').toUpperCase();
  const { overview } = useLiveMarket();

  const [interval, setInterval] = useState<CandleInterval>(CandleInterval.D1);
  const [candles, setCandles] = useState<MarketCandleDto[]>([]);
  const [meta, setMeta] = useState('Loading real OHLCV candles...');
  const [instrumentName, setInstrumentName] = useState<string>(rawSymbol);
  const [activeSetup, setActiveSetup] = useState<SetupItem | null>(null);
  const [showSetupLines, setShowSetupLines] = useState(true);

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

      <Card title={`${rawSymbol} OHLCV`} subtitle={meta}>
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

        <CandlestickChart candles={candles} height={460} setupOverlay={setupOverlay} />
      </Card>
    </div>
  );
}
