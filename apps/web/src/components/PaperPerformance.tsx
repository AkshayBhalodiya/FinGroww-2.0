'use client';

import { useEffect, useState } from 'react';
import { PaperPerformanceDto, PaperPerformanceGroupDto } from '@atp/types';
import { BarList } from './ui/Charts';
import { Card, EmptyState, ErrorState, LoadingState } from './ui/Primitives';
import { apiClient } from '../lib/api';

const inr = (n: number) => `${n < 0 ? '−' : ''}₹${Math.abs(n).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const tone = (n: number) => (n >= 0 ? 'var(--bullish)' : 'var(--bearish)');
/** Below this, a win rate says little about how the next trades will go. */
const SMALL_SAMPLE = 30;

/** `version` changes whenever the ledger changes, so the report reloads after each fill. */
export function PaperPerformance({ accountId, version }: { accountId: string; version: number }) {
  const [report, setReport] = useState<PaperPerformanceDto | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    apiClient
      .getPaperPerformance(accountId)
      .then((res) => {
        if (!current) return;
        setReport(res.data);
        setError(null);
      })
      .catch((err) => current && setError((err as Error).message));
    return () => {
      current = false;
    };
  }, [accountId, version]);

  const o = report?.overall;
  return (
    <Card title="Performance report" subtitle="Closed simulated trades only, after charges">
      {error ? (
        <ErrorState message={error} />
      ) : !report || !o ? (
        <LoadingState label="Loading report..." />
      ) : o.trades === 0 ? (
        <EmptyState title="No closed trades yet" description="Win rate and drawdown appear after a position is closed." />
      ) : (
        <div style={{ display: 'grid', gap: 16 }} className="tabular-nums">
          {o.trades < SMALL_SAMPLE && (
            <div style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)' }}>
              Only {o.trades} closed trade(s). Treat these figures as early until there are at least {SMALL_SAMPLE}.
            </div>
          )}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 8 }}>
            {[
              { label: 'Net P&L', value: inr(o.netPnl), color: tone(o.netPnl) },
              { label: 'Win rate', value: `${o.winRate}% (${o.wins}W / ${o.losses}L)` },
              { label: 'Average win', value: inr(o.avgWin) },
              { label: 'Average loss', value: inr(o.avgLoss) },
              { label: 'Per trade', value: inr(o.expectancy), color: tone(o.expectancy) },
              { label: 'Profit factor', value: o.profitFactor === null ? '—' : String(o.profitFactor) },
              { label: 'Max drawdown', value: `${inr(report.maxDrawdown)} (${report.maxDrawdownPercent}%)` },
              { label: 'Charges', value: inr(o.charges) },
            ].map((m) => (
              <div key={m.label} style={{ padding: '8px 12px', borderRadius: 8, backgroundColor: 'var(--bg-elevated)' }}>
                <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>{m.label}</div>
                <div style={{ fontWeight: 500, color: m.color ?? 'var(--text-primary)' }}>{m.value}</div>
              </div>
            ))}
          </div>
          {(
            [
              ['By strategy', report.byStrategy],
              ['Auto-trade vs manual', report.byOrigin],
              ['By instrument', report.byInstrument],
              ['By exit', report.byExit],
            ] as Array<[string, PaperPerformanceGroupDto[]]>
          ).map(([title, groups]) => (
            <div key={title}>
              <div style={{ fontSize: '0.8125rem', fontWeight: 500, color: 'var(--text-secondary)', marginBottom: 8 }}>{title}</div>
              <BarList
                diverging
                format={(v) => inr(Math.round(v))}
                rows={groups.map((g) => ({ label: g.key, value: g.netPnl, sub: `${g.trades} trades · ${g.winRate}% win` }))}
              />
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}
