'use client';

import React from 'react';
import Link from 'next/link';
import {
  BarChart2,
  Bookmark,
  Briefcase,
  Filter,
  GraduationCap,
  Layers,
  Newspaper,
  PieChart,
  Rocket,
  ScanSearch,
  TrendingDown,
  TrendingUp,
  Zap,
} from 'lucide-react';
import { colors } from '@atp/ui-tokens';
import { Card, LoadingState } from '../components/ui/Primitives';
import { MarketHeatmap } from '../components/ui/MarketHeatmap';
import { useLiveMarket } from '../components/AppShell';
import { TelegramBanner } from '../components/TelegramBanner';
import { HomeSummary } from '../components/HomeSummary';

export default function HomePage() {
  const { overview, connected } = useLiveMarket();

  const totalBreadth = overview
    ? Math.max(1, overview.breadth.advances + overview.breadth.declines + overview.breadth.unchanged)
    : 1;
  const advPct = overview ? Math.round((overview.breadth.advances / totalBreadth) * 100) : 50;

  return (
    <div style={{ display: 'grid', gap: 20 }}>
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 12,
        }}
      >
        <div>
          <h1 style={{ margin: 0, fontSize: '1.5rem', letterSpacing: '-0.02em' }}>Market Overview</h1>
          <div style={{ fontSize: '0.84rem', color: colors.textSecondary, marginTop: 4 }}>
            {overview
              ? `Connection: ${connected ? 'WebSocket' : 'API'} • Feed: ${overview.source} (${overview.freshness}) • Updated ${new Date(overview.timestamp).toLocaleTimeString()}`
              : 'Waiting for a market data snapshot...'}
          </div>
        </div>

        <div style={{ display: 'flex', gap: 10 }}>
          <Link
            href="/trade-desk"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 7,
              background: 'linear-gradient(135deg, #3b82f6, #2563eb)',
              color: '#fff',
              padding: '9px 16px',
              borderRadius: 10,
              textDecoration: 'none',
              fontWeight: 600,
              fontSize: '0.85rem',
              boxShadow: '0 4px 14px rgba(59, 130, 246, 0.3)',
            }}
          >
            <Zap size={15} />
            Open AI Trade Desk
          </Link>
          <Link
            href="/options"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 7,
              border: '1px solid var(--border-subtle)',
              backgroundColor: 'rgba(13, 20, 36, 0.85)',
              color: 'var(--text-primary)',
              padding: '9px 16px',
              borderRadius: 10,
              textDecoration: 'none',
              fontWeight: 600,
              fontSize: '0.85rem',
            }}
          >
            <Layers size={15} />
            Options Chain
          </Link>
        </div>
      </div>

      <HomeSummary />

      <TelegramBanner />

      <section
        aria-label="Getting started flow"
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
          gap: 12,
        }}
      >
        {[
          {
            step: 'Step 1 · Market',
            title: 'Check Live Prices & Watchlist',
            desc: 'Track NIFTY 50, BANK NIFTY, and SENSEX live prices below or save your favorite stocks.',
            href: '/watchlists',
            cta: 'Open Watchlists',
            Icon: Bookmark,
          },
          {
            step: 'Step 2 · Research',
            title: 'Find Trades & Size Risk',
            desc: 'Explore AI Trade Signals, run Stock Screeners, and calculate safe quantity before entering.',
            href: '/capital-guard',
            cta: 'Position Calculator',
            Icon: Filter,
          },
          {
            step: 'Step 3 · Execute',
            title: 'Practice or Track Portfolio',
            desc: 'Test strategies risk-free in Paper Trading or review your holdings in Portfolio Health.',
            href: '/paper-trading',
            cta: 'Open Paper Trading',
            Icon: Briefcase,
          },
        ].map(({ step, title, desc, href, cta, Icon }) => (
          <div
            key={step}
            style={{
              padding: 16,
              borderRadius: 12,
              backgroundColor: 'rgba(13, 20, 36, 0.85)',
              border: `1px solid ${colors.borderSubtle}`,
              display: 'grid',
              gap: 8,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#60a5fa', fontSize: '0.76rem', fontWeight: 700, textTransform: 'uppercase' }}>
              <Icon size={14} />
              <span>{step}</span>
            </div>
            <div style={{ fontWeight: 700, fontSize: '0.96rem', color: colors.textPrimary }}>{title}</div>
            <div style={{ fontSize: '0.82rem', color: colors.textSecondary, lineHeight: 1.45 }}>{desc}</div>
            <Link href={href} style={{ fontSize: '0.82rem', fontWeight: 600, color: '#60a5fa', textDecoration: 'none', marginTop: 2 }}>
              {cta} →
            </Link>
          </div>
        ))}
      </section>

      {!overview ? (
        <Card>
          <LoadingState label="Waiting for a market data snapshot..." />
        </Card>
      ) : (
        <>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(6, minmax(150px, 1fr))',
              gap: 10,
              overflowX: 'auto',
              paddingBottom: 4,
            }}
          >
            {overview.indices.map((idx) => {
              const up = idx.change >= 0;
              return (
                <Link
                  key={idx.symbol}
                  href={`/chart/${encodeURIComponent(idx.symbol)}`}
                  className="tabular-nums"
                  style={{
                    padding: '13px 14px',
                    borderRadius: 12,
                    background: 'rgba(13, 20, 36, 0.85)',
                    backdropFilter: 'blur(12px)',
                    border: '1px solid var(--border-subtle)',
                    display: 'grid',
                    gap: 6,
                    textDecoration: 'none',
                    color: 'inherit',
                    transition: 'border-color 0.15s ease, transform 0.12s ease',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                    <span style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', fontWeight: 700, letterSpacing: '0.02em', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {idx.name}
                    </span>
                    <span
                      style={{
                        fontSize: '0.6rem',
                        fontWeight: 700,
                        padding: '2px 6px',
                        borderRadius: 999,
                        backgroundColor: 'rgba(59, 130, 246, 0.16)',
                        color: '#60a5fa',
                        flexShrink: 0,
                      }}
                    >
                      {idx.freshness}
                    </span>
                  </div>
                  <div style={{ fontSize: '1.35rem', fontWeight: 800, letterSpacing: '-0.03em' }}>
                    {idx.lastPrice.toLocaleString('en-IN')}
                  </div>
                  <div
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                      fontSize: '0.78rem',
                      fontWeight: 600,
                      color: up ? 'var(--bullish)' : 'var(--bearish)',
                    }}
                  >
                    {up ? <TrendingUp size={13} /> : <TrendingDown size={13} />}
                    {up ? '+' : ''}
                    {idx.change} ({up ? '+' : ''}
                    {idx.changePercent}%)
                  </div>
                </Link>
              );
            })}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: 14 }}>
            <Card title="Top Gainers" subtitle={`Top Buy • ${overview.freshness}`}>
              <div style={{ display: 'grid', gap: 7 }} className="tabular-nums">
                {overview.gainers.map((g) => (
                  <Link
                    key={g.symbol}
                    href={`/chart/${encodeURIComponent(g.symbol)}`}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      padding: '8px 10px',
                      borderRadius: 8,
                      backgroundColor: colors.bgElevated,
                      color: colors.textPrimary,
                      textDecoration: 'none',
                      fontSize: '0.84rem',
                    }}
                  >
                    <strong>{g.symbol}</strong>
                    <span>
                      ₹{g.lastPrice.toLocaleString('en-IN')}{' '}
                      <span style={{ color: colors.bullish, fontWeight: 700 }}>
                        {g.changePercent >= 0 ? '+' : ''}
                        {g.changePercent}%
                      </span>
                    </span>
                  </Link>
                ))}
              </div>
            </Card>

            <Card title="Top Losers" subtitle={`Top Loss • ${overview.freshness}`}>
              <div style={{ display: 'grid', gap: 7 }} className="tabular-nums">
                {overview.losers.map((l) => (
                  <Link
                    key={l.symbol}
                    href={`/chart/${encodeURIComponent(l.symbol)}`}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      padding: '8px 10px',
                      borderRadius: 8,
                      backgroundColor: colors.bgElevated,
                      color: colors.textPrimary,
                      textDecoration: 'none',
                      fontSize: '0.84rem',
                    }}
                  >
                    <strong>{l.symbol}</strong>
                    <span>
                      ₹{l.lastPrice.toLocaleString('en-IN')}{' '}
                      <span style={{ color: colors.bearish, fontWeight: 700 }}>
                        {l.changePercent >= 0 ? '+' : ''}
                        {l.changePercent}%
                      </span>
                    </span>
                  </Link>
                ))}
              </div>
            </Card>

            <Card title="Top Volume" subtitle={`Most Active • ${overview.freshness}`}>
              <div style={{ display: 'grid', gap: 7 }} className="tabular-nums">
                {(overview.topVolume ?? []).map((v) => {
                  const volLabel = v.volume >= 1_000_000 ? `${(v.volume / 1_000_000).toFixed(2)}M` : `${Math.round(v.volume / 1_000)}K`;
                  return (
                    <Link
                      key={v.symbol}
                      href={`/chart/${encodeURIComponent(v.symbol)}`}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        padding: '8px 10px',
                        borderRadius: 8,
                        backgroundColor: colors.bgElevated,
                        color: colors.textPrimary,
                        textDecoration: 'none',
                        fontSize: '0.84rem',
                      }}
                    >
                      <strong>{v.symbol}</strong>
                      <span>
                        <span style={{ color: colors.brandPrimary, fontWeight: 700 }}>{volLabel}</span>{' '}
                        <span style={{ color: v.changePercent >= 0 ? colors.bullish : colors.bearish, fontSize: '0.78rem' }}>
                          ({v.changePercent >= 0 ? '+' : ''}{v.changePercent}%)
                        </span>
                      </span>
                    </Link>
                  );
                })}
              </div>
            </Card>

            <Card title="Top Sectors" subtitle={`Sector avg change • ${overview.freshness}`}>
              <div style={{ display: 'grid', gap: 7 }} className="tabular-nums">
                {(overview.topSectors ?? []).map((sec) => (
                  <div
                    key={sec.sector}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      padding: '8px 10px',
                      borderRadius: 8,
                      backgroundColor: colors.bgElevated,
                      fontSize: '0.84rem',
                    }}
                  >
                    <span>
                      <strong>{sec.sector}</strong>{' '}
                      <span style={{ color: colors.textMuted, fontSize: '0.74rem' }}>({sec.stockCount})</span>
                    </span>
                    <span style={{ color: sec.avgChangePercent >= 0 ? colors.bullish : colors.bearish, fontWeight: 700 }}>
                      {sec.avgChangePercent >= 0 ? '+' : ''}
                      {sec.avgChangePercent}%
                    </span>
                  </div>
                ))}
              </div>
            </Card>
          </div>

          <Card title="Market Breadth" subtitle={`Advance / Decline across ${totalBreadth} tracked stocks`}>
            <div style={{ display: 'grid', gap: 10 }}>
              <div style={{ height: 10, borderRadius: 999, backgroundColor: colors.bearish, overflow: 'hidden' }}>
                <div style={{ width: `${advPct}%`, height: '100%', backgroundColor: colors.bullish }} />
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.86rem' }}>
                <span style={{ color: colors.bullish, fontWeight: 600 }}>Advances: {overview.breadth.advances}</span>
                <span style={{ color: colors.bearish, fontWeight: 600 }}>Declines: {overview.breadth.declines}</span>
              </div>
            </div>
          </Card>

          {overview.stocks && overview.stocks.length > 0 && (
            <Card
              title={`Index & F&O Constituents (${overview.stocks.length} Live Stocks)`}
              subtitle={`Heatmap by % change • Click any tile to open its Candlestick Chart (${overview.freshness})`}
            >
              <MarketHeatmap stocks={overview.stocks} />
            </Card>
          )}
        </>
      )}
    </div>
  );
}
