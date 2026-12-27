'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowUpRight, Check } from 'lucide-react';
import { HomeSummaryDto, MarketMood } from '@atp/types';
import { Card } from './ui/Primitives';
import { apiClient } from '../lib/api';

const moodColor: Record<MarketMood, string> = { BULLISH: 'var(--bullish)', BEARISH: 'var(--bearish)', SIDEWAYS: 'var(--warning)', UNKNOWN: 'var(--text-muted)' };
const moodLabel: Record<MarketMood, string> = { BULLISH: 'Bullish', BEARISH: 'Bearish', SIDEWAYS: 'Sideways', UNKNOWN: 'Unknown' };

export function HomeSummary() {
  const [data, setData] = useState<HomeSummaryDto | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    const load = () => apiClient.getHomeSummary().then((r) => alive && setData(r.data)).catch(() => alive && setFailed(true));
    void load();
    const t = setInterval(load, 60_000);
    return () => { alive = false; clearInterval(t); };
  }, []);

  if (failed && !data) return null;
  if (!data) return null;

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div
        style={{
          padding: 20,
          borderRadius: 12,
          border: '1px solid var(--border-subtle)',
          backgroundColor: 'var(--bg-surface)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 12,
        }}
      >
        <div>
          <div style={{ color: 'var(--text-secondary)', fontSize: '0.75rem' }}>Market mood</div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 4 }}>
            <span
              style={{
                width: 8,
                height: 8,
                borderRadius: '50%',
                backgroundColor: moodColor[data.mood],
                display: 'inline-block',
              }}
            />
            <span style={{ fontSize: '1.5rem', fontWeight: 500, color: 'var(--text-primary)' }}>
              {moodLabel[data.mood]}
            </span>
          </div>
        </div>
        <div style={{ color: 'var(--text-secondary)', fontSize: '0.8125rem' }}>
          {data.moodReason} · {data.source}
        </div>
      </div>

      {data.priorities.length > 0 && (
        <Card>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 16,
              marginBottom: 12,
              flexWrap: 'wrap',
            }}
          >
            <h2 style={{ margin: 0, fontSize: '1rem', fontWeight: 500, color: 'var(--text-primary)' }}>
              My priorities
            </h2>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }} className="tabular-nums">
                {data.prioritiesCompletePercent}% complete
              </span>
              <div
                style={{
                  width: 80,
                  height: 4,
                  borderRadius: 2,
                  backgroundColor: 'var(--bg-elevated)',
                  overflow: 'hidden',
                }}
              >
                <div
                  style={{
                    width: `${data.prioritiesCompletePercent}%`,
                    height: '100%',
                    backgroundColor: 'var(--bullish)',
                  }}
                />
              </div>
            </div>
          </div>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
              gap: 8,
            }}
          >
            {data.priorities.map((p) => (
              <Link key={p.id} href={p.route} className="priority-tile">
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                    <span
                      aria-hidden
                      style={{
                        width: 16,
                        height: 16,
                        borderRadius: 4,
                        border: `1px solid ${p.done ? 'var(--bullish)' : 'var(--border-strong)'}`,
                        backgroundColor: p.done ? 'rgba(76, 195, 138, 0.14)' : 'transparent',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color: 'var(--bullish)',
                        flexShrink: 0,
                      }}
                    >
                      {p.done && <Check size={12} strokeWidth={2} />}
                    </span>
                    <span
                      style={{
                        fontWeight: 500,
                        fontSize: '0.8125rem',
                        color: 'var(--text-primary)',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      {p.title}
                    </span>
                  </span>
                  <ArrowUpRight size={14} strokeWidth={1.5} color="var(--text-muted)" style={{ flexShrink: 0 }} />
                </div>
                <span
                  style={{
                    color: 'var(--text-secondary)',
                    fontSize: '0.75rem',
                    lineHeight: 1.4,
                    paddingLeft: 24,
                  }}
                >
                  {p.detail.replace(/\.$/, '')}
                </span>
              </Link>
            ))}
          </div>
        </Card>
      )}

      {data.buzz.length > 0 && (
        <Card title="Stocks in buzz" subtitle="Biggest movers among tracked stocks">
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {data.buzz.map((b) => (
              <div
                key={b.symbol}
                className="tabular-nums"
                style={{
                  padding: '8px 12px',
                  borderRadius: 8,
                  backgroundColor: 'var(--bg-elevated)',
                  border: '1px solid var(--border-subtle)',
                  fontSize: '0.8125rem',
                }}
              >
                <span style={{ fontWeight: 500 }}>{b.symbol}</span>{' '}
                <span style={{ color: b.direction === 'UP' ? 'var(--bullish)' : 'var(--bearish)' }}>
                  {b.direction === 'UP' ? '+' : ''}
                  {b.changePercent}%
                </span>
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}
