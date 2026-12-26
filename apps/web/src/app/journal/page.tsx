'use client';

import { useEffect, useState } from 'react';
import { JournalEntryItem, JournalSummary, SetupDirection } from '@atp/types';
import { colors } from '@atp/ui-tokens';
import { Card, EmptyState, ErrorState, LoadingState } from '../../components/ui/Primitives';
import { LiveAreaChart } from '../../components/ui/LiveChart';
import { BarList, SplitBar } from '../../components/ui/Charts';
import { apiClient } from '../../lib/api';

export default function JournalPage() {
  const [entries, setEntries] = useState<JournalEntryItem[]>([]);
  const [summary, setSummary] = useState<JournalSummary | null>(null);
  const [symbol, setSymbol] = useState('');
  const [direction, setDirection] = useState<SetupDirection>(SetupDirection.BUY);
  const [entryPrice, setEntryPrice] = useState('');
  const [exitPrice, setExitPrice] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [strategyTag, setStrategyTag] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  function load() {
    setLoading(true);
    Promise.all([apiClient.listJournalEntries(), apiClient.getJournalSummary()])
      .then(([e, s]) => {
        setEntries(e.data);
        setSummary(s.data);
      })
      .catch((err) => setError((err as Error).message))
      .finally(() => setLoading(false));
  }

  useEffect(() => {
    load();
  }, []);

  async function onCreate(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const parsedEntry = Number(entryPrice);
    const parsedExit = exitPrice.trim() ? Number(exitPrice) : undefined;
    const parsedQuantity = Number(quantity);
    if (
      !symbol.trim() ||
      !Number.isFinite(parsedEntry) ||
      parsedEntry < 0.05 ||
      (parsedExit !== undefined && (!Number.isFinite(parsedExit) || parsedExit < 0.05)) ||
      !Number.isInteger(parsedQuantity) ||
      parsedQuantity < 1
    ) {
      setError('Enter a symbol, valid entry/exit prices, and a whole-number quantity.');
      return;
    }

    try {
      await apiClient.createJournalEntry({
        symbol: symbol.trim().toUpperCase(),
        direction,
        entryPrice: parsedEntry,
        exitPrice: parsedExit,
        quantity: parsedQuantity,
        strategyTag: strategyTag.trim() || undefined,
      });
      setSymbol('');
      setEntryPrice('');
      setExitPrice('');
      setQuantity('1');
      setStrategyTag('');
      const [entryResult, summaryResult] = await Promise.all([
        apiClient.listJournalEntries(),
        apiClient.getJournalSummary(),
      ]);
      setEntries(entryResult.data);
      setSummary(summaryResult.data);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <div style={{ display: 'grid', gap: 20 }}>
      {summary && (
        <Card title="TradeJournal Summary" subtitle={summary.assumptionsNote}>
          <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap' }}>
            <div>Entries: <strong>{summary.totalEntries}</strong></div>
            <div>Wins: <strong style={{ color: colors.bullish }}>{summary.wins}</strong></div>
            <div>Losses: <strong style={{ color: colors.bearish }}>{summary.losses}</strong></div>
            <div>Win Rate: <strong>{summary.winRatePercent}%</strong></div>
            <div>Net P&L: <strong>₹{summary.totalNetPnl}</strong></div>
          </div>
        </Card>
      )}

      {(() => {
        const closed = [...entries].filter((e) => e.netPnl !== undefined).reverse();
        if (closed.length === 0) return null;
        const byTag = Object.entries(closed.reduce<Record<string, number>>((acc, e) => ({ ...acc, [e.strategyTag || 'Untagged']: (acc[e.strategyTag || 'Untagged'] ?? 0) + (e.netPnl as number) }), {}));
        let run = 0;
        return (
          <Card title="Performance charts" subtitle="Built from your closed journal entries">
            <div style={{ display: 'grid', gap: 26 }}>
              <div>
                <div style={{ fontSize: '0.82rem', fontWeight: 700, color: colors.textSecondary, marginBottom: 10 }}>Cumulative net P&amp;L</div>
                <LiveAreaChart zeroLine color={closed.reduce((a, e) => a + (e.netPnl as number), 0) >= 0 ? colors.bullish : colors.bearish} points={closed.map((e, i) => { run += e.netPnl as number; return { label: '#' + (i + 1), value: Math.round(run * 100) / 100 }; })} />
              </div>
              <div style={{ display: 'grid', gap: 28, gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))' }}>
                <div>
                  <div style={{ fontSize: '0.82rem', fontWeight: 700, color: colors.textSecondary, marginBottom: 10 }}>Net P&amp;L per trade</div>
                  <BarList diverging format={(v) => (v >= 0 ? '+' : '−') + '₹' + Math.abs(Math.round(v)).toLocaleString('en-IN')} rows={closed.slice(-10).map((e) => ({ label: e.symbol, value: e.netPnl as number, sub: e.direction }))} />
                </div>
                <div>
                  <div style={{ fontSize: '0.82rem', fontWeight: 700, color: colors.textSecondary, marginBottom: 10 }}>Net P&amp;L by strategy tag</div>
                  <BarList diverging format={(v) => (v >= 0 ? '+' : '−') + '₹' + Math.abs(Math.round(v)).toLocaleString('en-IN')} rows={byTag.map(([label, value]) => ({ label, value }))} />
                </div>
              </div>
              {summary && (
                <div>
                  <div style={{ fontSize: '0.82rem', fontWeight: 700, color: colors.textSecondary, marginBottom: 10 }}>Wins vs losses</div>
                  <SplitBar parts={[{ label: 'Wins', value: summary.wins, color: colors.bullish }, { label: 'Losses', value: summary.losses, color: colors.bearish }]} />
                </div>
              )}
            </div>
          </Card>
        );
      })()}


      <Card title="Log Trade" subtitle="Record entry, exit, charges, and tags">
        {error && <ErrorState message={error} />}
        <form onSubmit={onCreate} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 16 }}>
          <input aria-label="Symbol" required value={symbol} onChange={(e) => setSymbol(e.target.value)} placeholder="Symbol" style={{ padding: 8, borderRadius: 6, backgroundColor: colors.bgElevated, color: colors.textPrimary, border: `1px solid ${colors.borderSubtle}` }} />
          <select aria-label="Direction" value={direction} onChange={(e) => setDirection(e.target.value as SetupDirection)} style={{ padding: 8, borderRadius: 6, backgroundColor: colors.bgElevated, color: colors.textPrimary, border: `1px solid ${colors.borderSubtle}` }}>
            <option value={SetupDirection.BUY}>BUY</option>
            <option value={SetupDirection.SELL}>SELL</option>
          </select>
          <input aria-label="Entry price" type="number" min={0.05} step="0.05" required value={entryPrice} onChange={(e) => setEntryPrice(e.target.value)} placeholder="Entry ₹" style={{ padding: 8, borderRadius: 6, backgroundColor: colors.bgElevated, color: colors.textPrimary, border: `1px solid ${colors.borderSubtle}` }} />
          <input aria-label="Exit price" type="number" min={0.05} step="0.05" value={exitPrice} onChange={(e) => setExitPrice(e.target.value)} placeholder="Exit ₹ (optional)" style={{ padding: 8, borderRadius: 6, backgroundColor: colors.bgElevated, color: colors.textPrimary, border: `1px solid ${colors.borderSubtle}` }} />
          <input aria-label="Quantity" type="number" min={1} step={1} required value={quantity} onChange={(e) => setQuantity(e.target.value)} placeholder="Qty" style={{ padding: 8, borderRadius: 6, backgroundColor: colors.bgElevated, color: colors.textPrimary, border: `1px solid ${colors.borderSubtle}` }} />
          <input aria-label="Strategy tag" value={strategyTag} onChange={(e) => setStrategyTag(e.target.value)} placeholder="Strategy tag (optional)" style={{ padding: 8, borderRadius: 6, backgroundColor: colors.bgElevated, color: colors.textPrimary, border: `1px solid ${colors.borderSubtle}` }} />
          <button type="submit" style={{ padding: '8px 14px', borderRadius: 6, border: 'none', backgroundColor: colors.brandPrimary, color: '#fff', fontWeight: 600 }}>
            Add Entry
          </button>
        </form>
        {loading && <LoadingState label="Loading journal..." />}
        {!loading && entries.length === 0 ? (
          <EmptyState title="No journal entries yet" description="Log a completed or open trade to review your decisions and results." />
        ) : entries.map((item) => (
          <div key={item.id} style={{ padding: 10, borderBottom: `1px solid ${colors.borderSubtle}`, display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
            <span>{item.symbol} ({item.direction}) • Entry {item.entryPrice} → Exit {item.exitPrice ?? 'Open'} × {item.quantity}{item.strategyTag ? ` • ${item.strategyTag}` : ''}</span>
            <strong style={{ color: (item.netPnl ?? 0) >= 0 ? colors.bullish : colors.bearish }}>
              {item.netPnl !== undefined ? `₹${item.netPnl}` : 'OPEN'}
            </strong>
          </div>
        ))}
      </Card>
    </div>
  );
}
