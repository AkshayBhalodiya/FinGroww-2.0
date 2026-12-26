'use client';

import { useState } from 'react';
import { BacktestResultDto, BacktestTradeDto } from '@atp/types';
import { colors } from '@atp/ui-tokens';
import { Card, ErrorState } from '../../components/ui/Primitives';
import { LiveAreaChart } from '../../components/ui/LiveChart';
import { BarList } from '../../components/ui/Charts';
import { apiClient } from '../../lib/api';

export default function BacktestingPage() {
  const [strategyName, setStrategyName] = useState('VWAP Mean Reversion');
  const [symbol, setSymbol] = useState('RELIANCE');
  const [result, setResult] = useState<BacktestResultDto | null>(null);
  const [trades, setTrades] = useState<BacktestTradeDto[]>([]);
  const [error, setError] = useState<string | null>(null);

  async function onRun(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const res = await apiClient.runBacktest({ strategyName, symbol, transactionCostPerTrade: 40 });
      const tradeResult = await apiClient.getBacktestTrades(res.data.id);
      setResult(res.data);
      setTrades(tradeResult.data);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <div style={{ display: 'grid', gap: 20 }}>
      <Card title="Strategy Backtesting" subtitle="Illustrative simulation with transaction-cost assumptions">
        <div style={{ padding: 12, borderRadius: 10, backgroundColor: 'rgba(251, 191, 36, 0.12)', border: `1px solid ${colors.warning}`, color: colors.textSecondary, marginBottom: 14 }}>
          The current engine uses a fixed sample price series and trade rule, regardless of the strategy or symbol. These results are not real market history.
        </div>
        {error && <ErrorState message={error} />}
        <form onSubmit={onRun} style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <input value={strategyName} onChange={(e) => setStrategyName(e.target.value)} style={{ padding: 8, borderRadius: 6, backgroundColor: colors.bgElevated, color: colors.textPrimary, border: `1px solid ${colors.borderSubtle}` }} />
          <input value={symbol} onChange={(e) => setSymbol(e.target.value)} style={{ padding: 8, borderRadius: 6, backgroundColor: colors.bgElevated, color: colors.textPrimary, border: `1px solid ${colors.borderSubtle}` }} />
          <button type="submit" style={{ padding: '8px 14px', borderRadius: 6, border: 'none', backgroundColor: colors.brandPrimary, color: '#fff', fontWeight: 600 }}>
            Run Backtest
          </button>
        </form>
      </Card>

      {result && (
        <>
          <Card title={`${result.strategyName} (${result.label})`} subtitle={result.disclaimer}>
            <div>Return: <strong style={{ color: result.totalReturnPercent >= 0 ? colors.bullish : colors.bearish }}>{result.totalReturnPercent}%</strong></div>
            <div>Max Drawdown: <strong>{result.maxDrawdownPercent}%</strong></div>
            <div>Win Rate: <strong>{result.winRatePercent}%</strong> ({result.tradeCount} trades)</div>
            <div>Cost Assumption: <strong>₹{result.transactionCostPerTrade}/trade</strong></div>
          </Card>
          {trades.length > 1 && (
            <Card title="Equity curve" subtitle="Cumulative net P&L after costs, trade by trade (simulated)">
              <LiveAreaChart
                zeroLine
                color={trades.reduce((a, t) => a + t.netPnl, 0) >= 0 ? colors.bullish : colors.bearish}
                points={trades.reduce<Array<{ label: string; value: number }>>((acc, t, i) => [...acc, { label: '#' + (i + 1), value: Math.round(((acc[i - 1]?.value ?? 0) + t.netPnl) * 100) / 100 }], [])}
              />
              <div style={{ marginTop: 16 }}>
                <BarList diverging format={(v) => (v >= 0 ? '+' : '−') + '₹' + Math.abs(Math.round(v))} rows={trades.map((t, i) => ({ label: 'Trade ' + (i + 1), value: t.netPnl, sub: t.side }))} />
              </div>
            </Card>
          )}
          <Card title="Simulated trades" subtitle="Sample execution sequence">
            {trades.length === 0 ? (
              <div style={{ color: colors.textSecondary }}>No trades were produced by this run.</div>
            ) : trades.map((trade, index) => (
              <div key={`${trade.entryTime}-${index}`} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '9px 0', borderBottom: `1px solid ${colors.borderSubtle}` }}>
                <div>
                  <strong>{trade.side} · {trade.entryTime} → {trade.exitTime}</strong>
                  <div style={{ color: colors.textSecondary }}>₹{trade.entryPrice} → ₹{trade.exitPrice}</div>
                </div>
                <strong style={{ color: trade.netPnl >= 0 ? colors.bullish : colors.bearish }}>₹{trade.netPnl}</strong>
              </div>
            ))}
          </Card>
        </>
      )}
    </div>
  );
}
