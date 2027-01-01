'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { ArrowLeft, Layers, ShieldCheck, TrendingDown, TrendingUp, Wallet } from 'lucide-react';
import { PAPER_INDICES, CandleInterval, InstrumentItem, InstrumentType, MarketCandleDto, SetupItem, chartReadings, tradePlan } from '@atp/types';
import { colors } from '@atp/ui-tokens';
import { Card } from '../../../components/ui/Primitives';
import { CandlestickChart, ChartSetupOverlay, ChartStyle } from '../../../components/ui/CandlestickChart';
import { PriceAlertForm } from '../../../components/PriceAlertForm';
import { useLiveMarket } from '../../../components/AppShell';
import { apiClient } from '../../../lib/api';
import { PaperTicket } from '../../../components/PaperTicket';

const INTERVAL_MS: Record<CandleInterval, number> = {
  [CandleInterval.M1]: 60_000,
  [CandleInterval.M3]: 3 * 60_000,
  [CandleInterval.M5]: 5 * 60_000,
  [CandleInterval.M15]: 15 * 60_000,
  [CandleInterval.H1]: 60 * 60_000,
  [CandleInterval.D1]: 24 * 60 * 60_000,
};

type Range = '1D' | '5D' | '1M' | '3M' | '1Y';
type Mode = ChartStyle | 'HEIKIN_ASHI';

/** Calendar days to ask for, trading days to keep, and the intervals the data source can fill. */
const RANGES: Record<Range, { days: number; sessions?: number; intervals: CandleInterval[] }> = {
  '1D': { days: 5, sessions: 1, intervals: [CandleInterval.M1, CandleInterval.M3, CandleInterval.M5, CandleInterval.M15] },
  '5D': { days: 10, sessions: 5, intervals: [CandleInterval.M5, CandleInterval.M15, CandleInterval.H1] },
  '1M': { days: 31, intervals: [CandleInterval.M15, CandleInterval.H1, CandleInterval.D1] },
  '3M': { days: 92, intervals: [CandleInterval.H1, CandleInterval.D1] },
  '1Y': { days: 366, intervals: [CandleInterval.D1] },
};

const MODES: Array<[Mode, string]> = [['CANDLES', 'Candles'], ['HEIKIN_ASHI', 'Heikin-Ashi'], ['LINE', 'Line'], ['AREA', 'Area']];

const istDay = (iso: string) => new Date(Date.parse(iso) + 5.5 * 3_600_000).toISOString().slice(0, 10);

function lastSessions(candles: MarketCandleDto[], sessions?: number): MarketCandleDto[] {
  if (!sessions) return candles;
  const keep = new Set([...new Set(candles.map((c) => istDay(c.openTime)))].slice(-sessions));
  return candles.filter((c) => keep.has(istDay(c.openTime)));
}

const chip = (on: boolean) => ({
  padding: '6px 12px',
  borderRadius: 6,
  border: `1px solid ${on ? 'var(--border-strong)' : 'var(--border-subtle)'}`,
  backgroundColor: on ? 'var(--bg-elevated)' : 'transparent',
  color: on ? 'var(--text-primary)' : 'var(--text-secondary)',
  fontSize: '0.8rem',
  fontWeight: 500,
}) as const;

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

export default function SymbolChartPage() {
  const params = useParams<{ symbol: string }>();
  const rawSymbol = decodeURIComponent(params?.symbol ?? 'NIFTY').toUpperCase();
  const { overview } = useLiveMarket();

  const router = useRouter();
  const [range, setRange] = useState<Range>('3M');
  const [interval, setChartInterval] = useState<CandleInterval>(CandleInterval.D1);
  const [mode, setMode] = useState<Mode>('CANDLES');
  const [candles, setCandles] = useState<MarketCandleDto[]>([]);
  const [meta, setMeta] = useState('Loading candles...');
  const [simulated, setSimulated] = useState(false);
  const [instrument, setInstrument] = useState<InstrumentItem | null>(null);
  const [activeSetup, setActiveSetup] = useState<SetupItem | null>(null);
  const [showSetupLines, setShowSetupLines] = useState(true);
  const [query, setQuery] = useState('');
  const [matches, setMatches] = useState<InstrumentItem[]>([]);
  const [tick, setTick] = useState(0);
  const [copied, setCopied] = useState<{ symbol: string; stop: number; target: number } | null>(null);

  const displayCandles = useMemo(() => (mode === 'HEIKIN_ASHI' ? toHeikinAshi(candles) : candles), [candles, mode]);
  // Readings wait for a bar to close, so they do not flip while it is still moving.
  const readings = useMemo(() => chartReadings(candles.filter((c) => c.isClosed)), [candles]);

  // Entry is the last closed bar's close; the stop is the one the readings suggest.
  const lastClose = candles.filter((c) => c.isClosed).at(-1)?.close;
  const plan = readings?.stop != null && lastClose !== undefined ? tradePlan(lastClose, readings.stop) : null;

  useEffect(() => {
    if (query.trim().length < 2) {
      setMatches([]);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      apiClient.searchInstruments(query.trim()).then((res) => {
        if (!cancelled) setMatches(res.data.slice(0, 8));
      }).catch(() => {});
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query]);

  // Intraday charts follow the bar being formed.
  useEffect(() => {
    if (interval === CandleInterval.D1) return;
    const timer = setInterval(() => setTick((n) => n + 1), 30_000);
    return () => clearInterval(timer);
  }, [interval]);

  function pickRange(next: Range) {
    setRange(next);
    const allowed = RANGES[next].intervals;
    if (!allowed.includes(interval)) setChartInterval(next === '3M' || next === '1M' ? allowed[allowed.length - 1] : allowed.includes(CandleInterval.M5) ? CandleInterval.M5 : allowed[Math.min(1, allowed.length - 1)]);
  }

  useEffect(() => {
    let cancelled = false;
    apiClient
      .listSetups()
      .then((res) => {
        if (cancelled) return;
        const found = res.data.find((s) => s.symbol.toUpperCase() === rawSymbol) ?? null;
        setActiveSetup(found);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [rawSymbol]);

  const setupOverlay: ChartSetupOverlay | null = useMemo(
    () =>
      activeSetup && showSetupLines
        ? {
            direction: activeSetup.direction as 'BUY' | 'SELL',
            entryMin: activeSetup.entryZone.min,
            entryMax: activeSetup.entryZone.max,
            stopLoss: activeSetup.stopLoss,
            targets: activeSetup.targets,
          }
        : null,
    [activeSetup, showSetupLines],
  );

  const liveIndex = overview?.indices.find((i) => i.symbol === rawSymbol);
  const liveStock = overview?.stocks?.find((s) => s.symbol === rawSymbol);
  const livePrice = liveIndex?.lastPrice ?? liveStock?.lastPrice;
  const livePct = liveIndex?.changePercent ?? liveStock?.changePercent;

  useEffect(() => {
    let cancelled = false;
    setInstrument(null);
    apiClient.searchInstruments(rawSymbol).then((res) => {
      if (cancelled) return;
      const match = res.data.find((item) => item.symbol.toUpperCase() === rawSymbol) ?? null;
      setInstrument(match);
      if (!match) {
        setCandles([]);
        setMeta(`No instrument found for ${rawSymbol}`);
      }
    }).catch((err) => {
      if (!cancelled) setMeta((err as Error).message);
    });
    return () => {
      cancelled = true;
    };
  }, [rawSymbol]);

  useEffect(() => {
    if (!instrument) return;
    let cancelled = false;
    (async () => {
      try {
        const stepMs = INTERVAL_MS[interval];
        const toMs = Math.floor(Date.now() / stepMs) * stepMs;
        const res = await apiClient.getInstrumentCandles(instrument.id, interval, {
          from: new Date(toMs - RANGES[range].days * 86_400_000).toISOString(),
          to: new Date(toMs).toISOString(),
        }, true);
        if (cancelled) return;
        const bars = lastSessions(res.data.candles, RANGES[range].sessions);
        setCandles(bars);
        setSimulated(res.data.label === 'SIMULATED');
        const open = bars.filter((c) => !c.isClosed).length;
        setMeta(`${res.data.source} • ${res.data.label} • ${bars.length - open} closed bars${open ? ' + 1 forming' : ''}`);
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
  }, [instrument, interval, range, tick]);

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 18 }}>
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
            <h1 style={{ margin: 0, fontSize: '1.55rem' }}>{rawSymbol}</h1>
            <span style={{ color: colors.textSecondary, fontSize: '0.9rem' }}>{instrument?.name}</span>
          </div>
        </div>

        <div style={{ position: 'relative' }}>
          <input
            aria-label="Search stock or index"
            placeholder="Search stock or index"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            style={{ height: 36, width: 240, padding: '0 12px', borderRadius: 8, border: '1px solid var(--border-subtle)', backgroundColor: 'var(--bg-surface)', color: 'var(--text-primary)' }}
          />
          {matches.length > 0 && (
            <div style={{ position: 'absolute', top: 40, left: 0, right: 0, zIndex: 20, borderRadius: 8, border: '1px solid var(--border-strong)', backgroundColor: 'var(--bg-surface)', display: 'grid' }}>
              {matches.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    setQuery('');
                    router.push(`/chart/${encodeURIComponent(m.symbol)}`);
                  }}
                  style={{ padding: '8px 12px', textAlign: 'left', border: 'none', background: 'transparent', color: 'var(--text-primary)', fontSize: '0.8125rem' }}
                >
                  <strong>{m.symbol}</strong> <span style={{ color: 'var(--text-secondary)' }}>{m.name}</span>
                </button>
              ))}
            </div>
          )}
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
        {simulated && (
          <div role="alert" style={{ marginBottom: 12, padding: '8px 12px', borderRadius: 8, border: '1px solid var(--warning)', color: 'var(--warning)', fontSize: '0.8125rem' }}>
            No market data came back, so these candles are simulated. Do not trade on them.
          </div>
        )}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 12, flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', gap: 6 }} role="group" aria-label="Range">
              {(Object.keys(RANGES) as Range[]).map((r) => (
                <button key={r} type="button" aria-pressed={range === r} style={chip(range === r)} onClick={() => pickRange(r)}>{r}</button>
              ))}
            </div>
            <div style={{ display: 'flex', gap: 6 }} role="group" aria-label="Candle interval">
              {RANGES[range].intervals.map((tf) => (
                <button key={tf} type="button" aria-pressed={interval === tf} style={chip(interval === tf)} onClick={() => setChartInterval(tf)}>{tf}</button>
              ))}
            </div>
          </div>

          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
            <select aria-label="Chart style" value={mode} onChange={(e) => setMode(e.target.value as Mode)} style={{ ...chip(true), height: 32 }}>
              {MODES.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
            <button type="button" style={chip(false)} onClick={() => setTick((n) => n + 1)}>Refresh</button>
            <Link href="/replay" style={{ ...chip(false), textDecoration: 'none' }}>Replay</Link>
            <Link
              href={`/options?symbol=${encodeURIComponent((PAPER_INDICES as readonly string[]).includes(rawSymbol) ? rawSymbol : 'NIFTY')}`}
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

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(280px, 100%), 1fr))', gap: 16, alignItems: 'start' }}>
          <div style={{ gridColumn: '1 / -1', minWidth: 0 }}>
            <CandlestickChart
              candles={displayCandles}
              symbol={rawSymbol}
              viewKey={`${rawSymbol}-${range}-${interval}`}
              style={mode === 'HEIKIN_ASHI' ? 'CANDLES' : mode}
              height={460}
              setupOverlay={setupOverlay}
            />
          </div>

          <PaperTicket symbol={rawSymbol} isIndex={instrument?.instrumentType === InstrumentType.INDEX} livePrice={livePrice} plan={copied?.symbol === rawSymbol ? copied : null} />

          <div style={{ padding: 16, borderRadius: 12, border: '1px solid var(--border-subtle)', display: 'grid', gap: 10, fontSize: '0.8125rem' }} className="tabular-nums">
            <div style={{ fontWeight: 500, fontSize: '0.9375rem' }}>Chart readings</div>
            {!readings ? (
              <div style={{ color: 'var(--text-muted)' }}>Needs at least 35 bars; pick a longer range.</div>
            ) : (
              <>
                <div style={{ fontWeight: 500, color: readings.bias === 'BULL' ? 'var(--bullish)' : readings.bias === 'BEAR' ? 'var(--bearish)' : 'var(--text-primary)' }}>
                  {readings.bias === 'BULL' ? 'Leaning up' : readings.bias === 'BEAR' ? 'Leaning down' : 'No clear lean'} ({readings.score > 0 ? '+' : ''}{readings.score}) · {readings.agree} of {readings.readings.length} agree
                </div>
                {readings.readings.map((r) => (
                  <div key={r.name} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, borderBottom: '1px solid var(--border-subtle)', paddingBottom: 6 }}>
                    <span><strong style={{ fontWeight: 500 }}>{r.name}</strong> <span style={{ color: 'var(--text-secondary)' }}>{r.note}</span></span>
                    <span style={{ color: r.score > 0 ? 'var(--bullish)' : r.score < 0 ? 'var(--bearish)' : 'var(--text-secondary)' }}>{r.score > 0 ? '+' : ''}{r.score}</span>
                  </div>
                ))}
                <div style={{ color: 'var(--text-secondary)' }}>
                  <strong style={{ fontWeight: 500, color: readings.volatility.level === 'WIDE' ? 'var(--warning)' : 'var(--text-primary)' }}>
                    {readings.volatility.level === 'QUIET' ? 'Quieter than usual' : readings.volatility.level === 'WIDE' ? 'Wider than usual' : 'Usual range'}
                  </strong>{' '}
                  · ATR ₹{readings.volatility.atr.toLocaleString('en-IN')} ({readings.volatility.atrPct}% a bar)
                </div>
                {plan && (
                  <div style={{ display: 'grid', gap: 6 }}>
                    <div style={{ fontWeight: 500 }}>{plan.side === 'BUY' ? 'Buy' : 'Sell'} plan from these bars</div>
                    <div>
                      Entry ₹{plan.entry.toLocaleString('en-IN')} · <span style={{ color: 'var(--bearish)' }}>stop ₹{plan.stop.toLocaleString('en-IN')}</span> (1.5 ATR)
                    </div>
                    <div style={{ color: 'var(--bullish)' }}>
                      {plan.targets.map((t, i) => `T${i + 1} ₹${t.toLocaleString('en-IN')}`).join(' · ')} <span style={{ color: 'var(--text-muted)' }}>(1.5R, 2.5R, 3.5R)</span>
                    </div>
                    {plan.side === 'BUY' && instrument?.instrumentType !== InstrumentType.INDEX && (
                      <button type="button" style={{ ...chip(false), justifySelf: 'start' }} onClick={() => setCopied({ symbol: rawSymbol, stop: plan.stop, target: plan.targets[0] })}>
                        Use stop and T1 in the order
                      </button>
                    )}
                  </div>
                )}
                <div style={{ color: 'var(--text-muted)', fontSize: '0.75rem' }}>Describes the bars on screen. It is not advice or a forecast.</div>
              </>
            )}
          </div>
        </div>
      </Card>
    </div>
  );
}
