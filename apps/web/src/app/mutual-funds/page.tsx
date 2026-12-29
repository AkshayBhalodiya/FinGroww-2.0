'use client';

import { useEffect, useState } from 'react';
import { MfPortfolioDto, MutualFundDto } from '@atp/types';
import { colors } from '@atp/ui-tokens';
import { Card, EmptyState, ErrorState, LoadingState } from '../../components/ui/Primitives';
import { BarList, Donut } from '../../components/ui/Charts';
import { apiClient } from '../../lib/api';

const inr = (n: number) => `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;

export default function MutualFundsPage() {
  const [pf, setPf] = useState<MfPortfolioDto | null>(null);
  const [catalog, setCatalog] = useState<MutualFundDto[]>([]);
  const [code, setCode] = useState('');
  const [units, setUnits] = useState('');
  const [avgNav, setAvgNav] = useState('');
  const [error, setError] = useState<string | null>(null);

  const load = () => {
    apiClient.getMfPortfolio().then((r) => setPf(r.data)).catch((e) => setError((e as Error).message));
    apiClient.listMutualFunds().then((r) => { setCatalog(r.data); setCode((c) => c || r.data[0]?.schemeCode || ''); }).catch((e) => setError((e as Error).message));
  };
  useEffect(load, []);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      setPf((await apiClient.addMfHolding({ schemeCode: code, units: Number(units), avgNav: Number(avgNav) })).data);
      setUnits(''); setAvgNav('');
    } catch (err) { setError((err as Error).message); }
  }
  async function remove(id: string) {
    try { setPf((await apiClient.removeMfHolding(id)).data); } catch (err) { setError((err as Error).message); }
  }

  const input = { padding: 8, borderRadius: 6, backgroundColor: colors.bgSurface, color: colors.textPrimary, border: `1px solid ${colors.borderSubtle}` } as const;

  return (
    <div style={{ display: 'grid', gap: 20 }}>
      {error && <ErrorState message={error} />}
      {!pf && !error && <LoadingState label="Loading mutual funds..." />}
      {pf && (
        <Card title="Current mutual funds value" subtitle={`NAVs are sample data (${pf.source}), not live AMFI NAVs`}>
          <div className="tabular-nums" style={{ fontSize: '2rem', fontWeight: 500 }}>{inr(pf.currentValue)}</div>
          <div style={{ color: pf.dayReturn >= 0 ? colors.bullish : colors.bearish }}>
            1 day return: {inr(pf.dayReturn)} ({pf.dayReturnPercent}%)
          </div>
          <div style={{ display: 'flex', gap: 14, marginTop: 14, flexWrap: 'wrap' }}>
            <div style={{ padding: 12, borderRadius: 10, backgroundColor: colors.bgElevated, minWidth: 140 }}>
              <div style={{ color: colors.textSecondary, fontSize: '0.75rem' }}>MF SCORE</div>
              <strong style={{ fontSize: '1.5rem' }}>{pf.score || '-'}</strong>
            </div>
            <div style={{ padding: 12, borderRadius: 10, backgroundColor: colors.bgElevated, minWidth: 140 }}>
              <div style={{ color: colors.textSecondary, fontSize: '0.75rem' }}>RED FLAGS</div>
              <strong style={{ fontSize: '1.5rem', color: pf.redFlags.length ? colors.bearish : colors.bullish }}>
                {pf.redFlags.length ? pf.redFlags.length : '✓ None'}
              </strong>
            </div>
          </div>
          {pf.redFlags.map((f, i) => (
            <div key={i} style={{ color: colors.warning, fontSize: '0.82rem', marginTop: 6 }}>⚠ {f.fundName}: {f.flag}</div>
          ))}
        </Card>
      )}
      {pf && (
        <Card title="Fund allocation & returns" subtitle="Share of current value, and gain or loss per fund">
          {pf.holdings.length === 0 ? <EmptyState title="No funds yet" description="Add a fund to see allocation and returns." /> : (
            <div style={{ display: 'grid', gap: 28, gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))' }}>
              <Donut
                centerLabel="Value"
                centerValue={inr(pf.currentValue)}
                format={inr}
                slices={pf.holdings.map((h) => ({ label: h.fund.name.replace(/ Fund.*$/, ''), value: h.currentValue }))}
              />
              <BarList
                diverging
                format={(v) => v.toFixed(1) + '%'}
                rows={[...pf.holdings].sort((a, b) => b.gainPercent - a.gainPercent).map((h) => ({ label: h.fund.name.replace(/ Fund.*$/, ''), value: h.gainPercent, sub: inr(h.gain) }))}
              />
            </div>
          )}
        </Card>
      )}
      {pf && (
        <Card title={`All (${pf.holdings.length})`}>
          {pf.holdings.length === 0 && <EmptyState title="No funds yet" description="Add a fund below to see value, score and red flags." />}
          {pf.holdings.map((h) => (
            <div key={h.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '10px 0', borderBottom: `1px solid ${colors.borderSubtle}`, alignItems: 'center' }}>
              <div>
                <strong>{h.fund.name}</strong>
                <div style={{ color: colors.textSecondary, fontSize: '0.78rem' }}>Score {h.fund.score} · {h.fund.category} · NAV {h.fund.nav}</div>
              </div>
              <div className="tabular-nums" style={{ textAlign: 'right', color: h.gain >= 0 ? colors.bullish : colors.bearish }}>
                {inr(h.gain)}<br />{h.gainPercent}%
              </div>
              <button onClick={() => void remove(h.id)} aria-label={`Remove ${h.fund.name}`} style={{ background: 'transparent', border: `1px solid ${colors.borderSubtle}`, color: colors.textSecondary, borderRadius: 6, cursor: 'pointer' }}>✕</button>
            </div>
          ))}
          <form onSubmit={add} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 14 }}>
            <select value={code} onChange={(e) => setCode(e.target.value)} style={input}>
              {catalog.map((f) => <option key={f.schemeCode} value={f.schemeCode}>{f.name}</option>)}
            </select>
            <input aria-label="Units" type="number" min={0.001} step="any" required placeholder="Units" value={units} onChange={(e) => setUnits(e.target.value)} style={{ ...input, width: 110 }} />
            <input aria-label="Average NAV" type="number" min={0.01} step="any" required placeholder="Avg NAV ₹" value={avgNav} onChange={(e) => setAvgNav(e.target.value)} style={{ ...input, width: 120 }} />
            <button type="submit" style={{ padding: '8px 14px', borderRadius: 6, border: 'none', backgroundColor: colors.brandPrimary, color: '#fff', fontWeight: 600 }}>Add fund</button>
          </form>
        </Card>
      )}
    </div>
  );
}
