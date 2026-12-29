'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { PresetScreenerDto, PresetScreenerRunDto } from '@atp/types';
import { colors } from '@atp/ui-tokens';
import { Card, ErrorState, LoadingState } from '../../components/ui/Primitives';
import { BarList } from '../../components/ui/Charts';
import { SourceBadge, UnavailableCard, reasonText } from '../../components/ui/SourceBadge';
import { apiClient } from '../../lib/api';

export default function ScreenersPage() {
  const [items, setItems] = useState<PresetScreenerDto[] | null>(null);
  const [run, setRun] = useState<PresetScreenerRunDto | null>(null);
  const [runningId, setRunningId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [unavailable, setUnavailable] = useState<PresetScreenerDto | null>(null);

  useEffect(() => {
    apiClient.listPresetScreeners().then((r) => setItems(r.data)).catch((e) => setError((e as Error).message));
  }, []);

  async function open(id: string) {
    setError(null);
    setUnavailable(null);
    setRunningId(id);
    try {
      setRun((await apiClient.runPresetScreener(id)).data);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setRunningId(null);
    }
  }

  const groups: Array<[string, 'SIGNAL' | 'GROWTH']> = [['Signal based screeners', 'SIGNAL'], ['Growth screeners', 'GROWTH']];

  return (
    <div style={{ display: 'grid', gap: 20 }}>
      {error && <ErrorState message={error} />}
      {!items && !error && <LoadingState label="Loading screeners..." />}
      {items && groups.map(([title, g]) => (
        <Card key={g} title={title} subtitle="203 NSE F&O stocks on daily bars (Yahoo, DEVELOPMENT data). Click any screener to filter.">
          <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fill, minmax(190px, 1fr))' }}>
            {items.filter((i) => i.group === g).map((i) => (
              <button
                key={i.id}
                onClick={() => {
                  if (i.locked) return setError('This screener needs a Premium plan (see Plans & Billing).');
                  if (!i.available) {
                    setRun(null);
                    return setUnavailable(i);
                  }
                  void open(i.id);
                }}
                style={{ textAlign: 'left', padding: 14, borderRadius: 12, border: `1px solid ${colors.borderSubtle}`, backgroundColor: colors.bgElevated, color: colors.textPrimary, cursor: 'pointer' }}
              >
                <span style={{ fontSize: '0.7rem', fontWeight: 500, color: i.tier === 'FREE' ? colors.bullish : colors.warning }}>
                  {i.tier === 'FREE' ? 'FREE' : i.locked ? '🔒 ONE' : 'ONE'}
                </span>
                <div style={{ fontWeight: 500, margin: '6px 0 2px' }}>{i.name}</div>
                {i.available ? (
                  <div style={{ color: colors.textSecondary, fontSize: '0.78rem' }}>{i.stockCount} stocks</div>
                ) : (
                  <div style={{ color: colors.warning, fontSize: '0.78rem' }}>{reasonText(i.reason)}</div>
                )}
              </button>
            ))}
          </div>
        </Card>
      ))}
      {unavailable && <UnavailableCard title={unavailable.name} reason={unavailable.reason} />}
      {runningId && <LoadingState label="Screening all 203 F&O stocks..." />}
      {run && !runningId && (
        <Card title={`${run.screener.name} (${run.results.length} matched)`} subtitle={run.screener.description}>
          <div style={{ marginBottom: 12, display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
            <SourceBadge source={run.source} freshness={run.freshness} label={run.label} />
            {run.skipped ? <span style={{ color: colors.textSecondary, fontSize: '0.78rem' }}>{run.skipped} skipped (missing or short history, or a split suspected)</span> : null}
          </div>
          {run.results.length === 0 && <div style={{ color: colors.textSecondary }}>No stocks match right now.</div>}
          {run.results.length > 0 && (
            <div style={{ marginBottom: 14 }}>
              <BarList diverging format={(v) => (v >= 0 ? '+' : '') + v.toFixed(2) + '%'} rows={run.results.slice(0, 15).map((r) => ({ label: r.symbol, value: r.changePercent, sub: '₹' + r.lastPrice }))} />
            </div>
          )}
          {run.results.map((r) => (
            <Link
              key={r.symbol}
              href={`/chart/${encodeURIComponent(r.symbol)}`}
              className="tabular-nums"
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                padding: '9px 6px',
                borderBottom: `1px solid ${colors.borderSubtle}`,
                color: colors.textPrimary,
                textDecoration: 'none',
              }}
            >
              <strong>{r.symbol}</strong>
              <span>₹{r.lastPrice} <span style={{ color: r.changePercent >= 0 ? colors.bullish : colors.bearish }}>{r.changePercent >= 0 ? '+' : ''}{r.changePercent}%</span></span>
              <span style={{ color: '#60a5fa' }}>{r.metric} →</span>
            </Link>
          ))}
        </Card>
      )}
    </div>
  );
}
