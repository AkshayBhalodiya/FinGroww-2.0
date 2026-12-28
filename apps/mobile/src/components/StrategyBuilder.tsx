import { useState } from 'react';
import { buildStrategy, OptionChainSnapshotDto, STRATEGY_TEMPLATES, StrategyPayoffResponse, StrategyTemplate } from '@atp/types';
import { colors } from '@atp/ui-tokens';
import { mobileApiClient } from '../lib/secure-api';
import { BarList } from './MobileCharts';
import { Button, Card, Choices, Field, Metrics, Muted, Notice, inr } from './ui';

const money = (v: number | 'UNLIMITED') => (v === 'UNLIMITED' ? 'Unlimited' : inr(v));

export function StrategyBuilder({ chain }: { chain: OptionChainSnapshotDto }) {
  const [template, setTemplate] = useState<StrategyTemplate>('BULL_CALL_SPREAD');
  const [lots, setLots] = useState('1');
  const [result, setResult] = useState<{ payoff: StrategyPayoffResponse; key: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const lotSize = chain.underlying === 'BANKNIFTY' ? 30 : 65;
  const count = Math.max(1, Math.floor(Number(lots)) || 1);
  const legs = buildStrategy(template, chain.strikes, chain.spotPrice, lotSize, count);
  // A result belongs to the chain and choices it was calculated from.
  const key = [chain.underlying, chain.expiry, chain.timestamp, template, count].join('|');
  const payoff = result?.key === key ? result.payoff : null;
  const view = STRATEGY_TEMPLATES.find((t) => t.value === template)!.view;

  async function calculate() {
    if (!legs) return;
    setError(null);
    try {
      setResult({ key, payoff: (await mobileApiClient.calculatePayoff(legs, chain.spotPrice)).data });
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <Card title="Strategy builder" subtitle="Legs are priced from the chain. Payoff is at expiry, before charges.">
      <Choices<StrategyTemplate> scroll value={template} onChange={setTemplate} options={STRATEGY_TEMPLATES.map((t) => ({ value: t.value, label: t.label }))} />
      <Muted>{view}</Muted>
      <Field label="Strategy lots" value={lots} onChangeText={setLots} keyboardType="number-pad" />
      {legs ? (
        legs.map((l) => (
          <Muted key={`${l.side}-${l.optionType}-${l.strike}`}>
            {l.side} {l.strike} {l.optionType} @ ₹{l.premium} · {l.lots} lot(s) of {l.lotSize}
          </Muted>
        ))
      ) : (
        <Notice tone="warning">This chain does not have all the strikes needed for this strategy.</Notice>
      )}
      <Button label="Show strategy payoff" disabled={!legs} onPress={() => void calculate()} />
      {error && <Notice tone="error">{error}</Notice>}
      {payoff && (
        <>
          <Metrics
            items={[
              { label: 'Max profit', value: money(payoff.maxProfit), color: colors.bullish },
              { label: 'Max loss', value: money(payoff.maxLoss), color: colors.bearish },
              { label: 'Net premium', value: inr(payoff.netPremium) },
              { label: 'Breakeven', value: payoff.breakevens.join(', ') || 'None' },
            ]}
          />
          {payoff.warnings?.map((w) => <Muted key={w} color={colors.warning}>{w}</Muted>)}
          <BarList
            diverging
            format={(v) => (v >= 0 ? '+' : '−') + '₹' + Math.abs(Math.round(v)).toLocaleString('en-IN')}
            rows={payoff.points.filter((_, i) => i % Math.ceil(payoff.points.length / 12) === 0).map((p) => ({ label: String(p.spot), value: p.pnl }))}
          />
        </>
      )}
    </Card>
  );
}
