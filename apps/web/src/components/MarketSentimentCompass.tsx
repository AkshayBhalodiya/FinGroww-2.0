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

const signed = (n: number) => `${n > 0 ? '+' : ''}${n}`;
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
              {index.barTime && (
                <span style={{ color: 'var(--text-muted)', fontSize: '0.75rem' }}>
                  last bar {new Date(index.barTime).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })} IST
                </span>
              )}
            </div>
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
      </div>
    </Card>
  );
}
