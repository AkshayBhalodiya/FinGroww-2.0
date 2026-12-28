'use client';

import { useState } from 'react';
import { buildStrategy, OptionChainSnapshotDto, PayoffLegInput, STRATEGY_TEMPLATES, StrategyPayoffResponse, StrategyTemplate } from '@atp/types';
import { colors } from '@atp/ui-tokens';
import { LiveAreaChart } from './ui/LiveChart';
import { Card } from './ui/Primitives';
import { apiClient } from '../lib/api';

const control: React.CSSProperties = {
  height: 32,
  padding: '0 10px',
  borderRadius: 8,
  border: '1px solid var(--border-subtle)',
  backgroundColor: 'var(--bg-elevated)',
  color: 'var(--text-primary)',
  fontSize: '0.8125rem',
};
const money = (v: number | 'UNLIMITED') => (v === 'UNLIMITED' ? 'Unlimited' : `₹${v.toLocaleString('en-IN')}`);

export function StrategyBuilder({ chain }: { chain: OptionChainSnapshotDto }) {
  const [template, setTemplate] = useState<StrategyTemplate>('BULL_CALL_SPREAD');
  const [lots, setLots] = useState(1);
  const [result, setResult] = useState<{ legs: PayoffLegInput[]; payoff: StrategyPayoffResponse; key: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const lotSize = chain.underlying === 'BANKNIFTY' ? 30 : 65;
  const legs = buildStrategy(template, chain.strikes, chain.spotPrice, lotSize, Math.max(1, lots));
  // A result belongs to the chain and choices it was calculated from.
  const key = [chain.underlying, chain.expiry, chain.timestamp, template, lots].join('|');
  const shown = result?.key === key ? result : null;
  const view = STRATEGY_TEMPLATES.find((t) => t.value === template)!.view;

  async function calculate() {
    if (!legs) return;
    setError(null);
    try {
      setResult({ legs, key, payoff: (await apiClient.calculatePayoff(legs, chain.spotPrice)).data });
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <Card title="Strategy builder" subtitle="Legs are priced from the chain above. Payoff is at expiry, before charges.">
      <div style={{ display: 'grid', gap: 12, fontSize: '0.875rem' }} className="tabular-nums">
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <select aria-label="Strategy" style={control} value={template} onChange={(e) => setTemplate(e.target.value as StrategyTemplate)}>
            {STRATEGY_TEMPLATES.map((t) => (
              <option key={t.value} value={t.value}>{t.label}</option>
            ))}
          </select>
          <input aria-label="Lots" type="number" min={1} style={{ ...control, width: 80 }} value={lots} onChange={(e) => setLots(Math.max(1, Math.floor(Number(e.target.value)) || 1))} />
          <button type="button" style={control} disabled={!legs} onClick={() => void calculate()}>Calculate payoff</button>
          <span style={{ color: 'var(--text-secondary)' }}>{view}</span>
        </div>
        {!legs && <div style={{ color: colors.warning }}>This chain does not have all the strikes needed for this strategy.</div>}
        {legs?.map((l) => (
          <div key={`${l.side}-${l.optionType}-${l.strike}`}>
            {l.side} {l.strike} {l.optionType} @ ₹{l.premium} · {l.lots} lot(s) of {l.lotSize}
          </div>
        ))}
        {error && <div style={{ color: colors.bearish }}>{error}</div>}
        {shown && (
          <>
            <div style={{ display: 'flex', gap: 20, flexWrap: 'wrap' }}>
              <div>Max profit: <strong style={{ color: colors.bullish }}>{money(shown.payoff.maxProfit)}</strong></div>
              <div>Max loss: <strong style={{ color: colors.bearish }}>{money(shown.payoff.maxLoss)}</strong></div>
              <div>Net premium: <strong>{money(shown.payoff.netPremium)}</strong></div>
              <div>Breakevens: <strong>{shown.payoff.breakevens.join(', ') || 'None'}</strong></div>
            </div>
            {shown.payoff.warnings?.map((w) => (
              <div key={w} style={{ color: colors.warning }}>⚠ {w}</div>
            ))}
            <LiveAreaChart points={shown.payoff.points.map((p) => ({ label: String(p.spot), value: p.pnl }))} color={colors.bullish} height={170} zeroLine />
          </>
        )}
      </div>
    </Card>
  );
}
