'use client';

import { useEffect, useState } from 'react';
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
import { CandleInterval, MarketCandleDto } from '@atp/types';
import { colors } from '@atp/ui-tokens';
import { Card, LoadingState } from '../components/ui/Primitives';
import { BarList } from '../components/ui/Charts';
import { CandlestickChart } from '../components/ui/CandlestickChart';
import { useLiveMarket } from '../components/AppShell';
import { TelegramBanner } from '../components/TelegramBanner';
import { HomeSummary } from '../components/HomeSummary';
import { apiClient } from '../lib/api';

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
  [CandleInterval.D1]: 120,
};

export default function HomePage() {
  const { overview, connected } = useLiveMarket();
  const [selectedSymbol, setSelectedSymbol] = useState<string>('NIFTY');
  const [chartInterval, setChartInterval] = useState<CandleInterval>(CandleInterval.D1);
  const [candles, setCandles] = useState<MarketCandleDto[]>([]);
  const [chartMeta, setChartMeta] = useState<string>('Loading...');
  const [indexFilter, setIndexFilter] = useState<'ALL' | 'NIFTY50' | 'BANKNIFTY' | 'SENSEX' | 'FNO'>('ALL');
  const [stockSearch, setStockSearch] = useState('');

  useEffect(() => {
    let cancelled = false;
    setChartMeta('Loading real OHLCV candles...');
    (async () => {
      try {
        const searchRes = await apiClient.searchInstruments(selectedSymbol);
        const match =
          searchRes.data.find((item) => item.symbol.toUpperCase() === selectedSymbol.toUpperCase()) ??
          searchRes.data[0];
        if (!match) {
          if (!cancelled) {
            setCandles([]);
            setChartMeta(`No instrument found for ${selectedSymbol}`);
          }
          return;
        }
        const stepMs = INTERVAL_MS[chartInterval];
        const toMs = Math.floor(Date.now() / stepMs) * stepMs;
        const fromMs = toMs - INTERVAL_LOOKBACK_DAYS[chartInterval] * 24 * 60 * 60_000;
        const res = await apiClient.getInstrumentCandles(match.id, chartInterval, {
          from: new Date(fromMs).toISOString(),
          to: new Date(toMs).toISOString(),
        });
        if (!cancelled) {
          setCandles(res.data.candles);
          setChartMeta(`${res.data.source} • ${res.data.label} (${res.data.candles.length} bars)`);
        }
      } catch (err) {
        if (!cancelled) {
          setCandles([]);
          setChartMeta((err as Error).message);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [selectedSymbol, chartInterval]);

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
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 14 }}>
            {overview.indices.map((idx) => {
              const up = idx.change >= 0;
              const selected = selectedSymbol === idx.symbol;
              return (
                <div
                  key={idx.symbol}
                  className="tabular-nums"
                  style={{
                    padding: 18,
                    borderRadius: 14,
                    background: selected
                      ? 'linear-gradient(145deg, rgba(59, 130, 246, 0.14), rgba(13, 20, 36, 0.92))'
                      : 'rgba(13, 20, 36, 0.85)',
                    backdropFilter: 'blur(12px)',
                    border: `1px solid ${selected ? 'var(--border-strong)' : 'var(--border-subtle)'}`,
                    display: 'grid',
                    gap: 8,
                    cursor: 'pointer',
                    transition: 'border-color 0.15s ease, transform 0.12s ease',
                  }}
                  onClick={() => setSelectedSymbol(idx.symbol)}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', fontWeight: 700, letterSpacing: '0.03em' }}>
                      {idx.name}
                    </span>
                    <span
                      style={{
                        fontSize: '0.66rem',
                        fontWeight: 700,
                        padding: '2px 8px',
                        borderRadius: 999,
                        backgroundColor: 'rgba(59, 130, 246, 0.16)',
                        color: '#60a5fa',
                      }}
                    >
                      {idx.freshness}
                    </span>
                  </div>
                  <div style={{ fontSize: '1.75rem', fontWeight: 800, letterSpacing: '-0.03em' }}>
                    {idx.lastPrice.toLocaleString('en-IN')}
                  </div>
                  <div
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 5,
                      fontSize: '0.86rem',
                      fontWeight: 600,
                      color: up ? 'var(--bullish)' : 'var(--bearish)',
                    }}
                  >
                    {up ? <TrendingUp size={14} /> : <TrendingDown size={14} />}
                    {up ? '+' : ''}
                    {idx.change} ({up ? '+' : ''}
                    {idx.changePercent}%)
                  </div>
                </div>
              );
            })}
          </div>

          <Card
            title={`${selectedSymbol} — Real Candlestick Chart`}
            subtitle={`${chartMeta} • Click any index or stock below to load its chart`}
          >
            <div style={{ display: 'flex', gap: 6, marginBottom: 10, flexWrap: 'wrap' }}>
              {[CandleInterval.M5, CandleInterval.M15, CandleInterval.H1, CandleInterval.D1].map((tf) => (
                <button
                  key={tf}
                  type="button"
                  onClick={() => setChartInterval(tf)}
                  style={{
                    padding: '5px 11px',
                    borderRadius: 6,
                    border: `1px solid ${chartInterval === tf ? colors.brandPrimary : colors.borderSubtle}`,
                    backgroundColor: chartInterval === tf ? colors.brandPrimary : 'transparent',
                    color: chartInterval === tf ? '#fff' : colors.textPrimary,
                    fontSize: '0.78rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  {tf}
                </button>
              ))}
            </div>
            <CandlestickChart candles={candles} height={340} />
          </Card>

          <Card title="Today's movers" subtitle={'Change % of tracked stocks • ' + overview.freshness}>
            <BarList
              diverging
              format={(v) => (v >= 0 ? '+' : '') + v.toFixed(2) + '%'}
              rows={[...overview.gainers, ...overview.losers].sort((a, b) => b.changePercent - a.changePercent).map((m) => ({ label: m.symbol, value: m.changePercent, sub: '₹' + m.lastPrice.toLocaleString('en-IN') }))}
            />
          </Card>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 16 }}>
            <Card title="Top Gainers" subtitle={`Feed leaders • ${overview.freshness}`}>
              <div style={{ display: 'grid', gap: 8 }} className="tabular-nums">
                {overview.gainers.map((g) => (
                  <div
                    key={g.symbol}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      padding: '8px 10px',
                      borderRadius: 8,
                      backgroundColor: colors.bgElevated,
                      fontSize: '0.88rem',
                    }}
                  >
                    <strong>{g.symbol}</strong>
                    <span>
                      ₹{g.lastPrice.toLocaleString('en-IN')}{' '}
                      <span style={{ color: colors.bullish, fontWeight: 600 }}>
                        {g.changePercent >= 0 ? '+' : ''}
                        {g.changePercent}%
                      </span>
                    </span>
                  </div>
                ))}
              </div>
            </Card>

            <Card title="Top Losers" subtitle={`Feed laggards • ${overview.freshness}`}>
              <div style={{ display: 'grid', gap: 8 }} className="tabular-nums">
                {overview.losers.map((l) => (
                  <div
                    key={l.symbol}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      padding: '8px 10px',
                      borderRadius: 8,
                      backgroundColor: colors.bgElevated,
                      fontSize: '0.88rem',
                    }}
                  >
                    <strong>{l.symbol}</strong>
                    <span>
                      ₹{l.lastPrice.toLocaleString('en-IN')}{' '}
                      <span style={{ color: colors.bearish, fontWeight: 600 }}>
                        {l.changePercent >= 0 ? '+' : ''}
                        {l.changePercent}%
                      </span>
                    </span>
                  </div>
                ))}
              </div>
            </Card>

            <Card title="Market Breadth" subtitle="Tracked NIFTY bellwethers">
              <div style={{ display: 'grid', gap: 12 }}>
                <div style={{ height: 10, borderRadius: 999, backgroundColor: colors.bearish, overflow: 'hidden' }}>
                  <div style={{ width: `${advPct}%`, height: '100%', backgroundColor: colors.bullish }} />
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.86rem' }}>
                  <span style={{ color: colors.bullish, fontWeight: 600 }}>Advances: {overview.breadth.advances}</span>
                  <span style={{ color: colors.bearish, fontWeight: 600 }}>Declines: {overview.breadth.declines}</span>
                </div>
              </div>
            </Card>
          </div>

          {overview.stocks && overview.stocks.length > 0 && (
            <Card
              title={`Index & F&O Constituents (${overview.stocks.length} Live Stocks)`}
              subtitle={`All NIFTY 50, BANK NIFTY, SENSEX & NSE F&O live prices • ${overview.freshness}`}
            >
              <div style={{ display: 'grid', gap: 12 }}>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {(['ALL', 'NIFTY50', 'BANKNIFTY', 'SENSEX', 'FNO'] as const).map((tab) => (
                      <button
                        key={tab}
                        onClick={() => setIndexFilter(tab)}
                        style={{
                          padding: '6px 12px',
                          borderRadius: 8,
                          border: `1px solid ${indexFilter === tab ? colors.brandPrimary : colors.borderSubtle}`,
                          backgroundColor: indexFilter === tab ? colors.brandPrimary : 'transparent',
                          color: indexFilter === tab ? '#fff' : colors.textPrimary,
                          fontWeight: 600,
                          fontSize: '0.8rem',
                          cursor: 'pointer',
                        }}
                      >
                        {tab === 'ALL' ? 'All Stocks' : tab === 'NIFTY50' ? 'NIFTY 50' : tab === 'BANKNIFTY' ? 'BANK NIFTY' : tab === 'SENSEX' ? 'SENSEX' : 'F&O All'}
                      </button>
                    ))}
                  </div>
                  <input
                    placeholder="Filter symbol..."
                    value={stockSearch}
                    onChange={(e) => setStockSearch(e.target.value)}
                    style={{
                      padding: '6px 10px',
                      borderRadius: 8,
                      border: `1px solid ${colors.borderSubtle}`,
                      backgroundColor: colors.bgElevated,
                      color: colors.textPrimary,
                      fontSize: '0.84rem',
                    }}
                  />
                </div>
                <div
                  className="tabular-nums"
                  style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(190px, 1fr))', gap: 8 }}
                >
                  {overview.stocks
                    .filter((s) => indexFilter === 'ALL' || s.indices.includes(indexFilter))
                    .filter((s) => !stockSearch.trim() || s.symbol.includes(stockSearch.trim().toUpperCase()))
                    .map((s) => (
                      <button
                        key={s.symbol}
                        type="button"
                        onClick={() => setSelectedSymbol(s.symbol)}
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          padding: '9px 11px',
                          borderRadius: 8,
                          backgroundColor: selectedSymbol === s.symbol ? 'rgba(59, 130, 246, 0.18)' : colors.bgElevated,
                          border: `1px solid ${selectedSymbol === s.symbol ? colors.brandPrimary : 'transparent'}`,
                          color: colors.textPrimary,
                          fontSize: '0.84rem',
                          cursor: 'pointer',
                          textAlign: 'left',
                        }}
                      >
                        <div>
                          <strong>{s.symbol}</strong>
                          <div style={{ fontSize: '0.7rem', color: colors.textMuted }}>{s.indices.join(' · ')}</div>
                        </div>
                        <div style={{ textAlign: 'right' }}>
                          <div style={{ fontWeight: 700 }}>₹{s.lastPrice.toLocaleString('en-IN')}</div>
                          <div style={{ fontSize: '0.76rem', fontWeight: 600, color: s.changePercent >= 0 ? colors.bullish : colors.bearish }}>
                            {s.changePercent >= 0 ? '+' : ''}
                            {s.changePercent}%
                          </div>
                        </div>
                      </button>
                    ))}
                </div>
              </div>
            </Card>
          )}
        </>
      )}
    </div>
  );
}
