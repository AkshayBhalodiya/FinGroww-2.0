'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { HomeSummaryDto, MarketMood } from '@atp/types';
import { colors } from '@atp/ui-tokens';
import { Card } from './ui/Primitives';
import { apiClient } from '../lib/api';

const moodColor: Record<MarketMood, string> = { BULLISH: colors.bullish, BEARISH: colors.bearish, SIDEWAYS: colors.warning, UNKNOWN: colors.textMuted };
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
      <div style={{ padding: '18px 22px', borderRadius: 20, border: `1px solid ${colors.borderSubtle}`, borderLeft: `6px solid ${moodColor[data.mood]}`, background: 'linear-gradient(160deg, rgba(24,27,39,0.96), rgba(16,18,27,0.96))' }}>
        <div style={{ color: colors.textSecondary, fontSize: '0.85rem' }}>Market is</div>
        <div style={{ fontSize: '2rem', fontWeight: 800, letterSpacing: '-0.03em', color: moodColor[data.mood] }}>{moodLabel[data.mood]}</div>
        <div style={{ color: colors.textSecondary, fontSize: '0.8rem' }}>{data.moodReason} · {data.source}</div>
      </div>

      {data.priorities.length > 0 && (
        <Card title="My priorities" subtitle={`${data.prioritiesCompletePercent}% complete`}>
          <div style={{ display: 'grid', gap: 8 }}>
            {data.priorities.map((p) => (
              <Link key={p.id} href={p.route} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'center', padding: '10px 12px', borderRadius: 14, backgroundColor: colors.bgElevated, borderLeft: `3px solid ${p.done ? colors.bullish : colors.warning}`, textDecoration: 'none', color: colors.textPrimary }}>
                <span>
                  <strong>{p.title}</strong>
                  <span style={{ display: 'block', color: colors.textSecondary, fontSize: '0.8rem' }}>{p.detail}</span>
                </span>
                <span aria-hidden style={{ width: 20, height: 20, borderRadius: 10, border: `2px solid ${p.done ? colors.bullish : colors.borderSubtle}`, textAlign: 'center', lineHeight: '16px', color: colors.bullish, fontSize: 12 }}>{p.done ? '✓' : ''}</span>
              </Link>
            ))}
          </div>
        </Card>
      )}

      {data.buzz.length > 0 && (
        <Card title="Stocks in buzz" subtitle="Biggest movers among tracked stocks">
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            {data.buzz.map((b) => (
              <div key={b.symbol} className="tabular-nums" style={{ padding: '8px 14px', borderRadius: 999, backgroundColor: colors.bgElevated, border: `1px solid ${b.direction === 'UP' ? colors.bullish : colors.bearish}` }}>
                <strong>{b.symbol}</strong>{' '}
                <span style={{ color: b.direction === 'UP' ? colors.bullish : colors.bearish }}>{b.direction === 'UP' ? '▲' : '▼'} {b.changePercent}%</span>
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}
