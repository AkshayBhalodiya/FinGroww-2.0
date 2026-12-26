'use client';

import { useEffect, useState } from 'react';
import { QuarterlyResultDto } from '@atp/types';
import { colors } from '@atp/ui-tokens';
import { Card, ErrorState, LoadingState } from '../../components/ui/Primitives';
import { BarList } from '../../components/ui/Charts';
import { apiClient } from '../../lib/api';

const verdictColor = { BEAT: colors.bullish, INLINE: colors.warning, MISS: colors.bearish } as const;
const pct = (n?: number) => (n === undefined ? '-' : `${n >= 0 ? '+' : ''}${n}%`);
const pctColor = (n?: number) => ((n ?? 0) >= 0 ? colors.bullish : colors.bearish);

export default function ResultsPage() {
  const [rows, setRows] = useState<QuarterlyResultDto[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    apiClient.listResults().then((r) => setRows(r.data)).catch((e) => setError((e as Error).message));
  }, []);

  const upcoming = rows?.filter((r) => r.status === 'UPCOMING') ?? [];
  const declared = rows?.filter((r) => r.status === 'DECLARED') ?? [];

  return (
    <div style={{ display: 'grid', gap: 20 }}>
      {error && <ErrorState message={error} />}
      {!rows && !error && <LoadingState label="Loading results..." />}
      {rows && (
        <Card title="Upcoming results" subtitle="Sample calendar (CURATED_MVP_FEED); confirm dates with the company's exchange filing">
          {upcoming.map((r) => (
            <div key={r.id} style={{ display: 'flex', justifyContent: 'space-between', padding: '9px 0', borderBottom: `1px solid ${colors.borderSubtle}` }}>
              <span><strong>{r.symbol}</strong> <span style={{ color: colors.textSecondary }}>{r.company}</span></span>
              <span className="tabular-nums">{r.quarter} · {r.resultDate}</span>
            </div>
          ))}
        </Card>
      )}
      {rows && (
        <Card title="Declared results" subtitle="Year-on-year change; verdict compares profit growth with a sample estimate">
          {declared.length > 0 && (
            <div style={{ display: 'grid', gap: 28, gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', marginBottom: 18 }}>
              <div>
                <div style={{ fontSize: '0.82rem', fontWeight: 700, color: colors.textSecondary, marginBottom: 10 }}>Revenue growth (YoY)</div>
                <BarList diverging format={(v) => (v >= 0 ? '+' : '') + v.toFixed(1) + '%'} rows={declared.filter((r) => r.revenueYoYPercent !== undefined).map((r) => ({ label: r.symbol, value: r.revenueYoYPercent as number }))} />
              </div>
              <div>
                <div style={{ fontSize: '0.82rem', fontWeight: 700, color: colors.textSecondary, marginBottom: 10 }}>Profit (PAT) growth (YoY)</div>
                <BarList diverging format={(v) => (v >= 0 ? '+' : '') + v.toFixed(1) + '%'} rows={declared.filter((r) => r.patYoYPercent !== undefined).map((r) => ({ label: r.symbol, value: r.patYoYPercent as number }))} />
              </div>
            </div>
          )}
          {declared.map((r) => (
            <div key={r.id} style={{ padding: '10px 0', borderBottom: `1px solid ${colors.borderSubtle}` }}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <strong>{r.symbol} <span style={{ color: colors.textSecondary, fontWeight: 400 }}>{r.quarter} · {r.resultDate}</span></strong>
                {r.verdict && <span style={{ color: verdictColor[r.verdict], fontWeight: 700 }}>{r.verdict}</span>}
              </div>
              <div className="tabular-nums" style={{ display: 'flex', gap: 18, flexWrap: 'wrap', fontSize: '0.86rem', marginTop: 4 }}>
                <span>Revenue ₹{r.revenueCr?.toLocaleString('en-IN')} Cr <span style={{ color: pctColor(r.revenueYoYPercent) }}>{pct(r.revenueYoYPercent)}</span></span>
                <span>PAT ₹{r.patCr?.toLocaleString('en-IN')} Cr <span style={{ color: pctColor(r.patYoYPercent) }}>{pct(r.patYoYPercent)}</span></span>
              </div>
            </div>
          ))}
        </Card>
      )}
    </div>
  );
}
