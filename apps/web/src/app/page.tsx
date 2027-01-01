'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ArrowUpRight,
  Layers,
  TrendingDown,
  TrendingUp,
  Zap,
} from 'lucide-react';
import { Card, LoadingState } from '../components/ui/Primitives';
import { MarketHeatmap } from '../components/ui/MarketHeatmap';
import { useLiveMarket } from '../components/AppShell';
import { MarketOverviewData, OptionMoversDto, paperSymbolLabel } from '@atp/types';
import { apiClient } from '../lib/api';
import { TelegramBanner } from '../components/TelegramBanner';
import { HomeSummary } from '../components/HomeSummary';
import { MorningBriefing } from '../components/MorningBriefing';
import { DashboardPortfolioStrip } from '../components/DashboardPortfolioStrip';

export default function HomePage() {
  const { overview, connected } = useLiveMarket();

  const totalBreadth = overview
    ? Math.max(1, overview.breadth.advances + overview.breadth.declines + overview.breadth.unchanged)
    : 1;
  const advPct = overview ? Math.round((overview.breadth.advances / totalBreadth) * 100) : 50;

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
          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginBottom: 4 }}>Home &rsaquo; Dashboard</div>
          <h1 style={{ margin: 0, fontSize: '1.75rem', fontWeight: 500, lineHeight: 1.15, color: 'var(--text-primary)' }}>
            Dashboard
          </h1>
          <div style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)', marginTop: 4 }} className="tabular-nums">
            {overview
              ? `${connected ? 'WebSocket' : 'API'} · ${overview.source} (${overview.freshness}) · Updated ${new Date(overview.timestamp).toLocaleTimeString()}`
              : 'Waiting for a market data snapshot'}
          </div>
        </div>

        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              height: 30,
              padding: '0 10px',
              borderRadius: 999,
              backgroundColor: 'rgba(76,195,138,0.12)',
              color: 'var(--bullish)',
              fontSize: '0.75rem',
              fontWeight: 500,
            }}
          >
            <span style={{ width: 6, height: 6, borderRadius: '50%', backgroundColor: 'var(--bullish)' }} />
            {overview?.freshness === 'LIVE' ? 'Market open' : 'Market snapshot'}
          </span>
          <Link
            href="/trade-desk"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 8,
              height: 36,
              backgroundColor: '#ededed',
              color: '#141415',
              padding: '0 16px',
              borderRadius: 8,
              textDecoration: 'none',
              fontWeight: 500,
              fontSize: '0.875rem',
            }}
          >
            <Zap size={16} strokeWidth={1.5} />
            Open AI Trade Desk
          </Link>
          <Link
            href="/options"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 8,
              height: 36,
              border: '1px solid var(--border-subtle)',
              backgroundColor: 'var(--bg-elevated)',
              color: 'var(--text-primary)',
              padding: '0 16px',
              borderRadius: 8,
              textDecoration: 'none',
              fontWeight: 500,
              fontSize: '0.875rem',
            }}
          >
            <Layers size={16} strokeWidth={1.5} />
            Options Chain
          </Link>
        </div>
      </div>

      {!overview ? (
        <>
          <DashboardPortfolioStrip />
          <Card>
            <LoadingState label="Waiting for a market data snapshot" />
          </Card>
        </>
      ) : (
        <>
          {/* 5-Column Index Ticker Strip — matching pedhi.in/app */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))',
              gap: 12,
            }}
          >
            {overview.indices.slice(0, 5).map((idx) => {
              const up = idx.change >= 0;
              return (
                <Link
                  key={idx.symbol}
                  href={`/chart/${encodeURIComponent(idx.symbol)}`}
                  className="index-card tabular-nums"
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <span
                      title={idx.name}
                      style={{
                        fontSize: '0.75rem',
                        color: 'var(--text-secondary)',
                        fontWeight: 500,
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        textTransform: 'uppercase',
                      }}
                    >
                      {idx.name}
                    </span>
                    <ArrowUpRight size={14} strokeWidth={1.5} color="var(--text-muted)" style={{ flexShrink: 0 }} />
                  </div>
                  <div style={{ fontSize: '1.375rem', fontWeight: 500, lineHeight: 1.15 }}>
                    {idx.lastPrice.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </div>
                  <div
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                      fontSize: '0.75rem',
                      fontWeight: 500,
                      color: up ? 'var(--bullish)' : 'var(--bearish)',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {up ? <TrendingUp size={14} strokeWidth={1.5} /> : <TrendingDown size={14} strokeWidth={1.5} />}
                    {up ? '+' : ''}
                    {idx.change.toFixed(2)} ({up ? '+' : ''}
                    {idx.changePercent.toFixed(2)}%)
                  </div>
                </Link>
              );
            })}
          </div>

          <DashboardPortfolioStrip rightColumn={<Movers overview={overview} />} />

          <MorningBriefing />
          <HomeSummary />
          <TelegramBanner />

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))', gap: 16 }}>

            <Card title="Top volume" subtitle={`Most active · ${overview.freshness}`}>
              <div style={{ display: 'grid', gap: 8 }} className="tabular-nums">
                {(overview.topVolume ?? []).map((v) => {
                  const volLabel = v.volume >= 1_000_000 ? `${(v.volume / 1_000_000).toFixed(2)}M` : `${Math.round(v.volume / 1_000)}K`;
                  return (
                    <Link
                      key={v.symbol}
                      href={`/chart/${encodeURIComponent(v.symbol)}`}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        height: 36,
                        padding: '0 12px',
                        borderRadius: 8,
                        backgroundColor: 'var(--bg-elevated)',
                        color: 'var(--text-primary)',
                        textDecoration: 'none',
                        fontSize: '0.875rem',
                      }}
                    >
                      <span style={{ fontWeight: 500 }}>{v.symbol}</span>
                      <span>
                        <span style={{ color: 'var(--text-primary)', fontWeight: 500 }}>{volLabel}</span>{' '}
                        <span style={{ color: v.changePercent >= 0 ? 'var(--bullish)' : 'var(--bearish)', fontSize: '0.8125rem' }}>
                          ({v.changePercent >= 0 ? '+' : ''}{v.changePercent.toFixed(2)}%)
                        </span>
                      </span>
                    </Link>
                  );
                })}
              </div>
            </Card>

            <Card title="Top sectors" subtitle={`Sector average change · ${overview.freshness}`}>
              <div style={{ display: 'grid', gap: 8 }} className="tabular-nums">
                {(overview.topSectors ?? []).map((sec) => (
                  <div
                    key={sec.sector}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      height: 36,
                      padding: '0 12px',
                      borderRadius: 8,
                      backgroundColor: 'var(--bg-elevated)',
                      fontSize: '0.875rem',
                    }}
                  >
                    <span>
                      <span style={{ fontWeight: 500 }}>{sec.sector}</span>{' '}
                      <span style={{ color: 'var(--text-muted)', fontSize: '0.75rem' }}>({sec.stockCount})</span>
                    </span>
                    <span style={{ color: sec.avgChangePercent >= 0 ? 'var(--bullish)' : 'var(--bearish)', fontWeight: 500 }}>
                      {sec.avgChangePercent >= 0 ? '+' : ''}
                      {sec.avgChangePercent.toFixed(2)}%
                    </span>
                  </div>
                ))}
              </div>
            </Card>
          </div>

          <Card title="Market breadth" subtitle={`Advance / decline across ${totalBreadth} tracked stocks`}>
            <div style={{ display: 'grid', gap: 12 }}>
              <div style={{ height: 8, borderRadius: 4, backgroundColor: 'var(--bearish)', overflow: 'hidden' }}>
                <div style={{ width: `${advPct}%`, height: '100%', backgroundColor: 'var(--bullish)' }} />
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.875rem' }} className="tabular-nums">
                <span style={{ color: 'var(--bullish)', fontWeight: 500 }}>Advances: {overview.breadth.advances}</span>
                <span style={{ color: 'var(--bearish)', fontWeight: 500 }}>Declines: {overview.breadth.declines}</span>
              </div>
            </div>
          </Card>

          {overview.stocks && overview.stocks.length > 0 && (
            <Card
              title={`Index & F&O constituents (${overview.stocks.length} stocks)`}
              subtitle={`Heatmap by % change · Click any tile to open its candlestick chart`}
            >
              <MarketHeatmap stocks={overview.stocks} />
            </Card>
          )}
          <div style={{ textAlign: 'right', fontSize: '0.75rem', color: 'var(--text-muted)' }}>
            Virtual money only · no real orders are sent
          </div>
        </>
      )}
    </div>
  );
}

const fmtPrice = (n: number) => n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function MoverList({ title, subtitle, rows }: { title: string; subtitle: string; rows: Array<{ key: string; label: string; href: string; price: number; change: number }> }) {
  return (
    <Card title={title} subtitle={subtitle}>
      <div style={{ display: 'grid', gap: 8 }} className="tabular-nums">
        {rows.length === 0 && <div style={{ fontSize: '0.8125rem', color: 'var(--text-muted)' }}>Nothing to show right now.</div>}
        {rows.map((r) => (
          <Link
            key={r.key}
            href={r.href}
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 8,
              minHeight: 36,
              padding: '4px 12px',
              borderRadius: 8,
              backgroundColor: 'var(--bg-elevated)',
              color: 'var(--text-primary)',
              textDecoration: 'none',
              fontSize: '0.8125rem',
            }}
          >
            <span style={{ fontWeight: 500, color: '#60a5fa' }}>{r.label}</span>
            <span style={{ whiteSpace: 'nowrap' }}>
              ₹{fmtPrice(r.price)}{' '}
              <span style={{ color: r.change >= 0 ? 'var(--bullish)' : 'var(--bearish)', fontWeight: 500 }}>
                {r.change >= 0 ? '+' : ''}
                {r.change.toFixed(2)}%
              </span>
            </span>
          </Link>
        ))}
      </div>
    </Card>
  );
}

/** Top gainers and losers, for shares or for index option contracts. */
function Movers({ overview }: { overview: MarketOverviewData }) {
  const [kind, setKind] = useState<'SHARES' | 'OPTIONS' | 'FUTURES'>('SHARES');
  const [options, setOptions] = useState<OptionMoversDto | null>(null);
  const [futures, setFutures] = useState<OptionMoversDto | null>(null);

  useEffect(() => {
    if (kind === 'SHARES') return;
    const set = kind === 'OPTIONS' ? setOptions : setFutures;
    const load = () =>
      void (kind === 'OPTIONS' ? apiClient.getOptionMovers() : apiClient.getFutureMovers())
        .then((res) => set(res.data))
        .catch(() => set({ gainers: [], losers: [] }));
    load();
    const timer = setInterval(load, 60_000);
    return () => clearInterval(timer);
  }, [kind]);

  const share = (s: MarketOverviewData['gainers'][number]) => ({ key: s.symbol, label: s.symbol, href: `/markets?symbol=${encodeURIComponent(s.symbol)}`, price: s.lastPrice, change: s.changePercent });
  const contract = (m: OptionMoversDto['gainers'][number]) => ({ key: m.symbol, label: paperSymbolLabel(m.symbol), href: `/chart/option?contract=${encodeURIComponent(m.symbol)}`, price: m.lastPrice, change: m.changePercent });
  const future = (m: OptionMoversDto['gainers'][number]) => ({ key: m.symbol, label: paperSymbolLabel(m.symbol), href: `/chart/future?contract=${encodeURIComponent(m.symbol)}`, price: m.lastPrice, change: m.changePercent });
  const rows = (side: 'gainers' | 'losers') =>
    kind === 'SHARES' ? overview[side].slice(0, 5).map(share) : kind === 'OPTIONS' ? (options?.[side] ?? []).map(contract) : (futures?.[side] ?? []).map(future);
  const gainers = rows('gainers');
  const losers = rows('losers');
  const note =
    kind === 'SHARES'
      ? overview.freshness
      : kind === 'OPTIONS'
        ? options ? 'NIFTY and BANKNIFTY, near the money' : 'Loading'
        : futures ? 'Near month, price estimated from the index' : 'Loading';

  return (
    <>
      <div style={{ display: 'flex', gap: 8 }}>
        {([['SHARES', 'Shares'], ['OPTIONS', 'Index options'], ['FUTURES', 'Index futures']] as const).map(([key, label]) => (
          <button
            key={key}
            type="button"
            aria-pressed={kind === key}
            onClick={() => setKind(key)}
            style={{
              height: 30,
              padding: '0 12px',
              borderRadius: 8,
              border: '1px solid var(--border-subtle)',
              backgroundColor: kind === key ? 'var(--bg-elevated)' : 'transparent',
              color: kind === key ? 'var(--text-primary)' : 'var(--text-secondary)',
              fontSize: '0.75rem',
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <MoverList title="Top gainers" subtitle={note} rows={gainers} />
      <MoverList title="Top losers" subtitle={note} rows={losers} />
    </>
  );
}
