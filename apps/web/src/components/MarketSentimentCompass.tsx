'use client';

import { useEffect, useState } from 'react';
import type { SentimentDto, SentimentFactorDto } from '@atp/types';
import { Card } from './ui/Primitives';
import { apiClient } from '../lib/api';

const NAMES: Record<SentimentFactorDto['key'], string> = {
  average: 'Against session average',
  ema: 'EMA 9 / 21 gap',
  day: 'Day move',
  pcr: 'Put-call ratio',
  breadth: 'Breadth',
};

const VOLATILITY = { QUIET: 'Quiet', NORMAL: 'Normal volatility', HIGH: 'High volatility' } as const;

const signed = (n: number) => `${n > 0 ? '+' : ''}${n}`;
const points = (n: number) => n.toLocaleString('en-IN', { maximumFractionDigits: 2 });
const away = (level: number, price: number) => `${signed(Math.round(level - price))} pts`;
const tone = (n: number) => (n >= 12 ? 'var(--bullish)' : n <= -12 ? 'var(--bearish)' : 'var(--warning)');
const shown = (f: SentimentFactorDto) => (f.value === null ? 'not known' : f.key === 'pcr' ? String(f.value) : `${signed(f.value)}%`);

export function MarketSentimentCompass() {
  const [data, setData] = useState<SentimentDto | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    const load = () =>
      apiClient
        .getSentiment()
        .then((r) => {
          if (alive) { setData(r.data); setFailed(false); }
        })
        .catch(() => { if (alive) setFailed(true); });
    void load();
    const timer = setInterval(load, 60_000);
    return () => { alive = false; clearInterval(timer); };
  }, []);

  return (
    <Card title="Market sentiment" subtitle="Five readings on 5-minute bars, -100 to +100. For review only: nothing is bought or sold on it.">
      {!data && <div style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)' }}>{failed ? 'Could not load.' : 'Reading the market…'}</div>}
      <div style={{ display: 'grid', gap: 14 }} className="tabular-nums">
        {data?.indices.map((index) => (
          <div key={index.underlying} style={{ display: 'grid', gap: 8 }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'baseline', fontSize: '0.875rem' }}>
              <strong>{index.underlying}</strong>
              <span style={{ color: tone(index.score), fontWeight: 600 }}>{signed(index.score)} · {index.label}</span>
              {index.daysToExpiry !== null && <span style={{ color: 'var(--text-secondary)', fontSize: '0.75rem' }}>{index.daysToExpiry} DTE</span>}
              {index.volatility && (
                <span style={{ color: index.volatility === 'HIGH' ? 'var(--warning)' : 'var(--text-secondary)', fontSize: '0.75rem' }}>
                  {VOLATILITY[index.volatility]} · ATR {index.atr} ({index.atrPct}%)
                </span>
              )}
              {index.barTime && (
                <span style={{ color: 'var(--text-muted)', fontSize: '0.75rem' }}>
                  last bar {new Date(index.barTime).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })} IST
                </span>
              )}
            </div>
            {index.price !== null && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, fontSize: '0.8125rem' }}>
                <span>
                  {points(index.price)}
                  {index.dayChangePct !== null && <span style={{ color: index.dayChangePct < 0 ? 'var(--bearish)' : 'var(--bullish)' }}> {signed(Math.round(index.dayChangePct * 100) / 100)}%</span>}
                </span>
                {index.support !== null && <span style={{ color: 'var(--text-secondary)' }}>Support {points(index.support)} (most put OI, {away(index.support, index.price)})</span>}
                {index.resistance !== null && <span style={{ color: 'var(--text-secondary)' }}>Resistance {points(index.resistance)} (most call OI, {away(index.resistance, index.price)})</span>}
              </div>
            )}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10 }}>
              {index.factors.map((f) => (
                <div key={f.key} style={{ padding: 10, borderRadius: 8, backgroundColor: 'var(--bg-elevated)', fontSize: '0.8125rem' }}>
                  <div style={{ color: 'var(--text-secondary)', fontSize: '0.75rem' }}>{NAMES[f.key]} ({shown(f)})</div>
                  <div style={{ fontWeight: 500, marginTop: 2 }}>{f.score === null ? '—' : signed(f.score)} / {f.weight}</div>
                </div>
              ))}
            </div>
          </div>
        ))}
        {data && data.advances + data.declines > 0 && (
          <div style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)' }}>
            Shares today: <span style={{ color: 'var(--bullish)' }}>{data.advances} up</span>, <span style={{ color: 'var(--bearish)' }}>{data.declines} down</span>
          </div>
        )}
      </div>
    </Card>
  );
}
