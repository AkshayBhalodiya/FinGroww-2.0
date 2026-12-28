'use client';

import { useCallback, useEffect, useState } from 'react';
import { LabStrategyResultDto, StrategyLabDto } from '@atp/types';
import { Card, EmptyState, ErrorState, LoadingState } from '../../components/ui/Primitives';
import { apiClient } from '../../lib/api';

const HORIZONS: Array<[LabStrategyResultDto['horizon'], string]> = [
  ['INTRADAY', 'Intraday (15-minute bars, about 60 days of history)'],
  ['SWING', 'Swing (daily bars, about 6 years)'],
  ['LONG_TERM', 'Long term (daily bars, about 6 years)'],
];
const muted = { fontSize: '0.8125rem', color: 'var(--text-secondary)' };
/** Net result per trade when each trade risks ₹1,000. */
const perTrade = (r: number) => `${r < 0 ? '−' : '+'}₹${Math.abs(Math.round(r * 1000)).toLocaleString('en-IN')}`;
const rupees = (n: number) => `₹${n.toLocaleString('en-IN')}`;
const tone = (r: number) => (r > 0 ? 'var(--bullish)' : 'var(--bearish)');

export default function StrategyLabPage() {
  const [data, setData] = useState<StrategyLabDto | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setData((await apiClient.getStrategyLab()).data);
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // A run takes a few minutes, so check back while it is going.
  useEffect(() => {
    if (!data?.running) return;
    const timer = setInterval(() => void load(), 10_000);
    return () => clearInterval(timer);
  }, [data?.running, load]);

  const run = async () => {
    try {
      setData((await apiClient.runStrategyLab()).data);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <div style={{ display: 'grid', gap: 16 }} className="tabular-nums">
      <div>
        <h1 style={{ marginBottom: 4 }}>Strategy Lab</h1>
        <div style={muted}>
          Well-known strategies replayed on real prices after charges. Auto-trade uses only those that made money in both
          the older and the newer period and also beat simply holding NIFTY. Past results do not promise future profit.
        </div>
      </div>
      {error && <ErrorState message={error} />}
      {!data ? (
        !error && <LoadingState label="Loading strategy results..." />
      ) : (
        <>
          <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
            <button
              onClick={run}
              disabled={data.running}
              style={{ padding: '8px 14px', borderRadius: 6, border: 'none', backgroundColor: 'var(--brand)', color: '#fff', fontWeight: 500, cursor: 'pointer', opacity: data.running ? 0.6 : 1 }}
            >
              {data.running ? 'Testing strategies...' : 'Run test now'}
            </button>
            <span style={muted}>
              {data.ranAt
                ? `Last run ${new Date(data.ranAt).toLocaleString('en-IN')} on ${data.symbols} stocks`
                : 'Not run yet. It takes a few minutes and then repeats every trading day after 4 pm.'}
            </span>
          </div>
          {data.error && <ErrorState message={data.error} />}
          {data.results.length > 0 && (
            <Card title="Signals to act on" subtitle="From passed strategies only, measured on the last closed day">
              {data.signals.length === 0 ? (
                <EmptyState title="No signal today" description="Strategies wait for their setup. Some only signal at the start of a month." />
              ) : (
                <div style={{ display: 'grid', gap: 8 }}>
                  {data.signals.map((s) => (
                    <div key={`${s.strategyId}-${s.symbol}`} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                      <strong>{s.symbol}</strong>
                      <span style={muted}>
                        {s.strategyName} · close ₹{s.close.toFixed(2)} · stop ₹{s.stop.toFixed(2)} · {s.barDate}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          )}
          {data.results.length > 0 &&
            HORIZONS.map(([horizon, title]) => (
              <Card key={horizon} title={title} subtitle="Per trade: average net result when each trade risks ₹1,000">
                <div style={{ display: 'grid', gap: 16 }}>
                  {data.results
                    .filter((r) => r.horizon === horizon)
                    .map((r) => (
                      <div key={r.id} style={{ display: 'grid', gap: 4 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                          <strong>{r.name}</strong>
                          <span style={{ fontWeight: 500, color: r.passed ? 'var(--bullish)' : 'var(--bearish)' }}>
                            {r.tradable ? 'Passed · in auto-trade' : r.passed ? 'Passed' : 'Not proven'}
                            {r.id === 'AI_SCANNER' && ' · auto-trade still uses it'}
                          </span>
                        </div>
                        <div style={muted}>{r.rules}</div>
                        <div style={{ fontSize: '0.875rem', display: 'flex', gap: 16, flexWrap: 'wrap' }}>
                          <span>Win rate {r.all.winRate}%</span>
                          <span style={{ color: tone(r.all.avgR) }}>Per trade {perTrade(r.all.avgR)}</span>
                          <span style={{ color: tone(r.newer.avgR) }}>
                            Since {r.splitDate}: {perTrade(r.newer.avgR)}
                          </span>
                          <span>Profit factor {r.all.profitFactor ?? '—'}</span>
                          <span>{r.all.trades} trades</span>
                        </div>
                        {!r.passed && <div style={muted}>{r.reasons.join('. ')}</div>}
                        {r.portfolio && (
                          <div style={{ fontSize: '0.875rem' }}>
                            ₹1,00,000 since {r.portfolio.from}: <strong>{rupees(r.portfolio.finalValue)}</strong> ({r.portfolio.cagrPercent}% a
                            year, worst fall {r.portfolio.maxDrawdownPercent}%) · NIFTY held: {rupees(r.portfolio.niftyFinalValue)} (
                            {r.portfolio.niftyCagrPercent}% a year, worst fall {r.portfolio.niftyMaxDrawdownPercent}%)
                          </div>
                        )}
                        {r.portfolio && r.portfolio.finalValue < r.portfolio.niftyFinalValue && (
                          <div style={{ fontSize: '0.8125rem', color: 'var(--bearish)' }}>Made less than simply holding NIFTY.</div>
                        )}
                        {r.years && r.years.length > 1 && (
                          <div style={{ fontSize: '0.8125rem', display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                            {r.years.map((y) => (
                              <span key={y.year} style={{ color: tone(y.avgR) }} title={`${y.trades} trades`}>
                                {y.year}: {perTrade(y.avgR)}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                </div>
              </Card>
            ))}
          <div style={muted}>
            Limits of this test: it uses today&apos;s F&amp;O stocks, so companies that fell out are missing and long-term
            results look better than they would have been. It replays one stock at a time and assumes there was cash for
            every trade. The ₹1,00,000 figure does limit cash: at most 5 positions, 1% risked per trade, taken in symbol
            order when there are more signals than room.
          </div>
        </>
      )}
    </div>
  );
}
