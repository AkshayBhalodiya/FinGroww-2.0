import { useEffect, useState } from 'react';
import { PaperPerformanceDto } from '@atp/types';
import { mobileApiClient } from '../lib/secure-api';
import { BarList } from './MobileCharts';
import { MobileEmptyState, MobileErrorBanner, MobileLoader } from './MobilePrimitives';
import { Card, Metrics, Muted, Notice, inr, pnlColor, signedInr } from './ui';

/** Below this, a win rate says little about how the next trades will go. */
const SMALL_SAMPLE = 30;

export function PaperReport({ accountId }: { accountId: string }) {
  const [report, setReport] = useState<PaperPerformanceDto | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    mobileApiClient
      .getPaperPerformance(accountId)
      .then((res) => current && setReport(res.data))
      .catch((err) => current && setError((err as Error).message));
    return () => {
      current = false;
    };
  }, [accountId]);

  if (error) return <MobileErrorBanner message={error} />;
  if (!report) return <MobileLoader label="Loading report..." />;
  const o = report.overall;
  if (o.trades === 0) {
    return <MobileEmptyState title="No closed trades yet" description="Win rate and drawdown appear after a position is closed." />;
  }
  return (
    <>
      {o.trades < SMALL_SAMPLE && (
        <Notice tone="warning">Only {o.trades} closed trade(s). Treat these figures as early until there are at least {SMALL_SAMPLE}.</Notice>
      )}
      <Metrics
        items={[
          { label: 'Net P&L', value: signedInr(o.netPnl), color: pnlColor(o.netPnl) },
          { label: 'Win rate', value: `${o.winRate}%` },
          { label: 'Wins / losses', value: `${o.wins} / ${o.losses}` },
          { label: 'Average win', value: inr(o.avgWin) },
          { label: 'Average loss', value: signedInr(o.avgLoss) },
          { label: 'Per trade', value: signedInr(o.expectancy), color: pnlColor(o.expectancy) },
          { label: 'Profit factor', value: o.profitFactor === null ? '—' : String(o.profitFactor) },
          { label: 'Max drawdown', value: inr(report.maxDrawdown) },
          { label: 'Charges', value: inr(o.charges) },
        ]}
      />
      {([
        ['By strategy', report.byStrategy],
        ['Auto-trade vs manual', report.byOrigin],
        ['By instrument', report.byInstrument],
        ['By exit', report.byExit],
      ] as const).map(([title, groups]) => (
        <Card key={title} title={title}>
          <BarList diverging format={(v) => signedInr(Math.round(v))} rows={groups.map((g) => ({ label: g.key, value: g.netPnl, sub: `${g.trades} · ${g.winRate}%` }))} />
          <Muted>Trades · win rate shown under each name</Muted>
        </Card>
      ))}
    </>
  );
}
