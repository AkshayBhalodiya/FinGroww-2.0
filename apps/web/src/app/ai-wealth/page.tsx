'use client';

import { useMemo, useState } from 'react';
import { SetupDirection } from '@atp/types';
import { Card } from '../../components/ui/Primitives';
import { useLiveMarket } from '../../components/AppShell';
import { apiClient, submitOrderWithConfirm } from '../../lib/api';

function fmt2(n: number): string {
  return n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export default function AiWealthPage() {
  const { overview } = useLiveMarket();
  const [sectorFilter, setSectorFilter] = useState('ALL');
  const [minScore, setMinScore] = useState(60);
  const [sipMonthly, setSipMonthly] = useState(25000);
  const [years, setYears] = useState(5);
  const [cagr, setCagr] = useState(15);
  const [classFilter, setClassFilter] = useState<'ALL' | 'STRONG CANDIDATE' | 'ACCUMULATE' | 'HOLD'>('ALL');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [selectedSymbol, setSelectedSymbol] = useState<string | null>(null);

  const candidates = useMemo(() => {
    const stocks = overview?.stocks ?? [];
    return stocks
      .map((s) => {
        // Deterministic multi-factor long-term score from live momentum, volume, and index membership
        const isCore = s.indices.includes('NIFTY50') || s.indices.includes('SENSEX');
        const fundScore = isCore ? 24 : 18;
        const valScore = s.changePercent < 0 && s.changePercent > -3 ? 22 : 17;
        const techScore = s.changePercent >= 0 ? 22 : 16;
        const dataScore = (s.volume ?? 0) > 1_000_000 ? 20 : 15;
        const score = Math.min(98, fundScore + valScore + techScore + dataScore);
        const timing =
          s.changePercent <= -1 ? 'Ideal Entry Now (Dip)' :
          s.changePercent <= 1.2 ? 'Accumulate' : 'Wait for Pullback';
        const classification = score >= 82 ? 'STRONG CANDIDATE' : score >= 72 ? 'ACCUMULATE' : 'HOLD';
        const cagrRate = isCore ? 0.14 : 0.17;
        const target3y = Math.round(s.lastPrice * Math.pow(1 + cagrRate, 3) * 100) / 100;
        const fairValue = Math.round(s.lastPrice * (1 + (score - 65) * 0.008) * 100) / 100;
        const mosPct = fairValue > 0 ? Math.round(((fairValue - s.lastPrice) / fairValue) * 1000) / 10 : 0;
        const sectorName = s.sector ?? 'Diversified';
        const isBfsi = /bank|fin|nbfc|insur/i.test(sectorName);
        return {
          ...s,
          score,
          fundScore,
          valScore,
          techScore,
          dataScore,
          timing,
          classification,
          target3y,
          fairValue,
          mosPct,
          cagrPct: Math.round(cagrRate * 1000) / 10,
          isBfsi,
          sectorName,
        };
      })
      .filter((c) => (sectorFilter === 'ALL' || c.sectorName === sectorFilter) && (classFilter === 'ALL' || c.classification === classFilter) && c.score >= minScore)
      .sort((a, b) => b.score - a.score);
  }, [overview, sectorFilter, classFilter, minScore]);

  const sectors = useMemo(() => {
    const set = new Set((overview?.stocks ?? []).map((s) => s.sector ?? 'Diversified'));
    return ['ALL', ...Array.from(set).sort()];
  }, [overview]);

  const futureValue = useMemo(() => {
    const r = cagr / 100 / 12;
    const n = years * 12;
    if (r <= 0) return sipMonthly * n;
    return sipMonthly * (((Math.pow(1 + r, n) - 1) / r) * (1 + r));
  }, [sipMonthly, years, cagr]);

  async function onBuyCnc(symbol: string, price: number) {
    setStatusMsg(null);
    try {
      const accRes = await apiClient.listPaperAccounts();
      let acc = accRes.data[0];
      if (!acc) acc = (await apiClient.createPaperAccount('Virtual Desk')).data;
      const qty = Math.max(1, Math.floor(25000 / Math.max(1, price)));
      const res = await submitOrderWithConfirm({
        accountId: acc.id,
        symbol,
        side: SetupDirection.BUY,
        orderType: 'MARKET',
        quantity: qty,
        requestedPrice: price,
        stopLoss: Math.round(price * 0.88 * 100) / 100,
        targetPrice: Math.round(price * 1.25 * 100) / 100,
        trailingSl: true,
        clientOrderId: `wealth-${symbol}-${Date.now()}`,
      });
      setStatusMsg(`CNC Paper order ${res.data.status}: ${symbol} x${res.data.quantity} @ ₹${fmt2(res.data.fillPrice ?? price)}`);
    } catch (err) {
      setStatusMsg(`Error: ${(err as Error).message}`);
    }
  }

  return (
    <div style={{ display: 'grid', gap: 20 }}>
      <div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 6 }}>
          <span style={{ fontSize: '0.6875rem', padding: '2px 8px', borderRadius: 999, backgroundColor: 'rgba(76,195,138,0.14)', color: 'var(--bullish)', fontWeight: 500 }}>AI - Wealth</span>
          <span style={{ fontSize: '0.6875rem', padding: '2px 8px', borderRadius: 999, border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)' }}>1–3+ Year NSE/BSE Compounding</span>
        </div>
        <h1 style={{ margin: 0, fontSize: '1.75rem', fontWeight: 500 }}>AI - Wealth</h1>
        <div style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)', marginTop: 4 }}>
          Long-term equity screener, 3Y compounding targets, SIP/CAGR simulator, and Paper CNC delivery orders
        </div>
      </div>

      <Card title="CAGR & SIP Simulator" subtitle="Project long-term wealth compounding">
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12, alignItems: 'end' }} className="tabular-nums">
          <label style={{ display: 'grid', gap: 4, fontSize: '0.8125rem', color: 'var(--text-secondary)' }}>
            <span>Monthly SIP (₹)</span>
            <input type="number" min={1000} step={1000} value={sipMonthly} onChange={(e) => setSipMonthly(Math.max(1000, Number(e.target.value)))} style={{ height: 34, padding: '0 10px', borderRadius: 8, backgroundColor: 'var(--bg-elevated)', color: 'var(--text-primary)', border: '1px solid var(--border-subtle)' }} />
          </label>
          <label style={{ display: 'grid', gap: 4, fontSize: '0.8125rem', color: 'var(--text-secondary)' }}>
            <span>Horizon (Years)</span>
            <input type="number" min={1} max={30} value={years} onChange={(e) => setYears(Math.max(1, Number(e.target.value)))} style={{ height: 34, padding: '0 10px', borderRadius: 8, backgroundColor: 'var(--bg-elevated)', color: 'var(--text-primary)', border: '1px solid var(--border-subtle)' }} />
          </label>
          <label style={{ display: 'grid', gap: 4, fontSize: '0.8125rem', color: 'var(--text-secondary)' }}>
            <span>Expected CAGR (%)</span>
            <input type="number" min={4} max={35} value={cagr} onChange={(e) => setCagr(Math.max(4, Number(e.target.value)))} style={{ height: 34, padding: '0 10px', borderRadius: 8, backgroundColor: 'var(--bg-elevated)', color: 'var(--text-primary)', border: '1px solid var(--border-subtle)' }} />
          </label>
          <div style={{ padding: 10, borderRadius: 8, backgroundColor: 'var(--bg-elevated)', border: '1px solid var(--border-subtle)' }}>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>Projected Corpus (Invested ₹{fmt2(sipMonthly * years * 12)})</div>
            <div style={{ fontSize: '1.125rem', fontWeight: 500, color: 'var(--bullish)' }}>₹{fmt2(futureValue)}</div>
          </div>
        </div>
      </Card>

      {statusMsg && (
        <div style={{ padding: '10px 12px', borderRadius: 8, border: '1px solid var(--border-strong)', backgroundColor: 'var(--bg-surface)', fontSize: '0.8125rem' }}>
          {statusMsg}
        </div>
      )}

      <Card title={`Top Compounding Picks (${candidates.length})`} subtitle="Live NSE F&O & Bluechip universe">
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
          <select
            value={sectorFilter}
            onChange={(e) => setSectorFilter(e.target.value)}
            style={{ height: 34, padding: '0 10px', borderRadius: 8, backgroundColor: 'var(--bg-elevated)', color: 'var(--text-primary)', border: '1px solid var(--border-subtle)', fontSize: '0.8125rem' }}
          >
            {sectors.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
          <select
            value={classFilter}
            onChange={(e) => setClassFilter(e.target.value as 'ALL' | 'STRONG CANDIDATE' | 'ACCUMULATE' | 'HOLD')}
            style={{ height: 34, padding: '0 10px', borderRadius: 8, backgroundColor: 'var(--bg-elevated)', color: 'var(--text-primary)', border: '1px solid var(--border-subtle)', fontSize: '0.8125rem' }}
          >
            <option value="ALL">All classifications</option>
            <option value="STRONG CANDIDATE">STRONG CANDIDATE</option>
            <option value="ACCUMULATE">ACCUMULATE</option>
            <option value="HOLD">HOLD</option>
          </select>
          <select
            value={minScore}
            onChange={(e) => setMinScore(Number(e.target.value))}
            style={{ height: 34, padding: '0 10px', borderRadius: 8, backgroundColor: 'var(--bg-elevated)', color: 'var(--text-primary)', border: '1px solid var(--border-subtle)', fontSize: '0.8125rem' }}
          >
            <option value={60}>Score 60+</option>
            <option value={75}>Score 75+</option>
            <option value={82}>Strong Candidates (82+)</option>
          </select>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 12 }} className="tabular-nums">
          {candidates.slice(0, 18).map((c) => (
            <div key={c.symbol} style={{ padding: 14, borderRadius: 10, backgroundColor: 'var(--bg-elevated)', border: '1px solid var(--border-subtle)', display: 'grid', gap: 8, fontSize: '0.8125rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                <span style={{ fontWeight: 500, fontSize: '0.9375rem' }}>
                  {c.symbol}
                  {c.isBfsi && (
                    <span style={{ marginLeft: 6, fontSize: '0.6875rem', padding: '1px 5px', borderRadius: 4, backgroundColor: 'rgba(96,165,250,0.14)', color: '#60a5fa' }}>
                      BFSI
                    </span>
                  )}
                </span>
                <span style={{ color: 'var(--bullish)', fontWeight: 500 }}>Score {c.score}/100</span>
              </div>
              <div style={{ color: 'var(--text-secondary)', fontSize: '0.75rem' }}>
                {c.sectorName} · {c.classification} · {c.timing}
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>CMP ₹{fmt2(c.lastPrice)}</span>
                <span style={{ color: 'var(--bullish)' }}>3Y ₹{fmt2(c.target3y)} ({c.cagrPct}% CAGR)</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                <span>Fair Value ₹{fmt2(c.fairValue)}</span>
                <span style={{ color: c.mosPct >= 0 ? 'var(--bullish)' : 'var(--bearish)' }}>MoS {c.mosPct >= 0 ? '+' : ''}{c.mosPct}%</span>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  onClick={() => void onBuyCnc(c.symbol, c.lastPrice)}
                  style={{ flex: 1, height: 32, borderRadius: 8, border: 'none', backgroundColor: '#ededed', color: '#141415', fontWeight: 500, fontSize: '0.8125rem' }}
                >
                  Buy CNC (Paper ₹25K)
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedSymbol(c.symbol)}
                  style={{ height: 32, padding: '0 12px', borderRadius: 8, border: '1px solid var(--border-subtle)', backgroundColor: 'transparent', color: 'var(--text-primary)', fontSize: '0.8125rem' }}
                >
                  Dossier
                </button>
              </div>
            </div>
          ))}
        </div>
      </Card>

      {selectedSymbol && (() => {
        const d = candidates.find((c) => c.symbol === selectedSymbol);
        if (!d) return null;
        return (
          <div style={{ position: 'fixed', inset: 0, zIndex: 50, backgroundColor: 'rgba(0,0,0,0.72)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
            <div style={{ width: '100%', maxWidth: 520 }}>
              <Card title={`${d.symbol} · Stock Dossier`} subtitle={`${d.sectorName} · ${d.classification} (${d.score}/100)`}>
                <div style={{ display: 'grid', gap: 10, fontSize: '0.8125rem' }} className="tabular-nums">
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                    <div style={{ padding: 10, borderRadius: 8, backgroundColor: 'var(--bg-elevated)' }}>
                      <div style={{ color: 'var(--text-secondary)', fontSize: '0.75rem' }}>Fundamentals / Core</div>
                      <div style={{ fontWeight: 500 }}>{d.fundScore}/25</div>
                    </div>
                    <div style={{ padding: 10, borderRadius: 8, backgroundColor: 'var(--bg-elevated)' }}>
                      <div style={{ color: 'var(--text-secondary)', fontSize: '0.75rem' }}>Valuation Pullback</div>
                      <div style={{ fontWeight: 500 }}>{d.valScore}/25</div>
                    </div>
                    <div style={{ padding: 10, borderRadius: 8, backgroundColor: 'var(--bg-elevated)' }}>
                      <div style={{ color: 'var(--text-secondary)', fontSize: '0.75rem' }}>Momentum &amp; Liquidity</div>
                      <div style={{ fontWeight: 500 }}>{d.techScore + d.dataScore}/50</div>
                    </div>
                    <div style={{ padding: 10, borderRadius: 8, backgroundColor: 'var(--bg-elevated)' }}>
                      <div style={{ color: 'var(--text-secondary)', fontSize: '0.75rem' }}>3Y Compounding Target</div>
                      <div style={{ fontWeight: 500, color: 'var(--bullish)' }}>₹{fmt2(d.target3y)}</div>
                    </div>
                  </div>
                  <div style={{ color: 'var(--text-secondary)' }}>
                    Timing verdict: <strong style={{ color: 'var(--text-primary)', fontWeight: 500 }}>{d.timing}</strong> · Suggested CNC SL: ₹{fmt2(d.lastPrice * 0.88)}
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button
                      type="button"
                      onClick={() => { void onBuyCnc(d.symbol, d.lastPrice); setSelectedSymbol(null); }}
                      style={{ height: 34, padding: '0 14px', borderRadius: 8, border: 'none', backgroundColor: '#ededed', color: '#141415', fontWeight: 500 }}
                    >
                      Buy CNC (Paper ₹25K)
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedSymbol(null)}
                      style={{ height: 34, padding: '0 14px', borderRadius: 8, border: '1px solid var(--border-subtle)', backgroundColor: 'transparent', color: 'var(--text-primary)' }}
                    >
                      Close
                    </button>
                  </div>
                </div>
              </Card>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
