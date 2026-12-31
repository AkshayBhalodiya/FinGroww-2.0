'use client';

import { useEffect, useState } from 'react';
import { OptionChainSnapshotDto, OptionType, SetupDirection } from '@atp/types';
import { Card } from '../../components/ui/Primitives';
import { useLiveMarket } from '../../components/AppShell';
import { apiClient, submitOrderWithConfirm } from '../../lib/api';

function fmt2(n: number): string {
  return n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export default function ComeBackPage() {
  const { overview } = useLiveMarket();
  const [moduleOn, setModuleOn] = useState(true);
  const [capitalPool, setCapitalPool] = useState(100000);
  const [orbEnabled, setOrbEnabled] = useState(true);
  const [rangeEnabled, setRangeEnabled] = useState(true);
  const [orbMode, setOrbMode] = useState<'TIERED' | 'HARD_1D' | 'HARD_5D'>('TIERED');
  const [execMode, setExecMode] = useState<'MANUAL' | 'AUTO'>('MANUAL');
  const [niftyChain, setNiftyChain] = useState<OptionChainSnapshotDto | null>(null);
  const [bankChain, setBankChain] = useState<OptionChainSnapshotDto | null>(null);
  const [cbScan, setCbScan] = useState<Awaited<ReturnType<typeof apiClient.scanComeBack>>['data'] | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      const [n, b, cb] = await Promise.all([
        apiClient.getOptionChain('NIFTY', undefined, 5).then((r) => r.data).catch(() => null),
        apiClient.getOptionChain('BANKNIFTY', undefined, 5).then((r) => r.data).catch(() => null),
        apiClient.scanComeBack().then((r) => r.data).catch(() => null),
      ]);
      if (!alive) return;
      if (n) setNiftyChain(n);
      if (b) setBankChain(b);
      if (cb) setCbScan(cb);
    };
    void load();
    const timer = setInterval(() => void load(), 10_000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, []);

  async function onDeployLeg(underlying: string, chain: OptionChainSnapshotDto | null, offsetSteps: number, optionType: OptionType) {
    if (!chain) return;
    setStatusMsg(null);
    try {
      const step = underlying === 'BANKNIFTY' ? 100 : 50;
      const targetStrike = Math.round(chain.spotPrice / step) * step + offsetSteps * step;
      const row = [...chain.strikes].sort((a, b) => Math.abs(a.strike - targetStrike) - Math.abs(b.strike - targetStrike))[0];
      const leg = optionType === OptionType.CE ? row?.ce : row?.pe;
      if (!row || !leg) return;

      const accRes = await apiClient.listPaperAccounts();
      let acc = accRes.data[0];
      if (!acc) acc = (await apiClient.createPaperAccount('Virtual Desk', 100000)).data;
      const lotSize = chain.lotSize ?? (underlying === 'NIFTY' ? 65 : 30);
      const contractSym = `${underlying}-${chain.expiry.replace(/-/g, '')}-${row.strike}-${optionType}`;
      const res = await submitOrderWithConfirm({
        accountId: acc.id,
        symbol: contractSym,
        side: SetupDirection.BUY,
        orderType: 'MARKET',
        quantity: lotSize,
        requestedPrice: leg.ltp,
        stopLoss: Math.max(0.5, Math.round(leg.ltp * 0.85 * 100) / 100),
        targetPrice: Math.round(leg.ltp * 1.35 * 100) / 100,
        trailingSl: true,
        clientOrderId: `cb-${contractSym}-${Date.now()}`,
      });
      setStatusMsg(`ComeBack order ${res.data.status}: ${contractSym} x${lotSize} @ ₹${fmt2(res.data.fillPrice ?? leg.ltp)}`);
    } catch (err) {
      setStatusMsg(`Error: ${(err as Error).message}`);
    }
  }

  const indices = [
    { symbol: 'NIFTY', chain: niftyChain, idx: overview?.indices.find((i) => i.symbol === 'NIFTY') },
    { symbol: 'BANKNIFTY', chain: bankChain, idx: overview?.indices.find((i) => i.symbol === 'BANKNIFTY') },
  ];

  return (
    <div style={{ display: 'grid', gap: 20 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 6 }}>
            <span style={{ fontSize: '0.6875rem', padding: '2px 8px', borderRadius: 999, backgroundColor: moduleOn ? 'rgba(76,195,138,0.14)' : 'var(--bg-elevated)', color: moduleOn ? 'var(--bullish)' : 'var(--text-secondary)', fontWeight: 500 }}>
              {moduleOn ? 'Active' : 'Paused'}
            </span>
            <span style={{ fontSize: '0.6875rem', padding: '2px 8px', borderRadius: 999, border: '1px solid var(--border-subtle)', color: 'var(--warning)' }}>
              SANDBOX · COMEBACK TAG
            </span>
          </div>
          <h1 style={{ margin: 0, fontSize: '1.75rem', fontWeight: 500 }}>ComeBack</h1>
          <div style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)', marginTop: 4 }}>
            Multi-strategy NIFTY &amp; BANKNIFTY options hub (5D High/Low + 15m ORB &amp; Range Detection)
          </div>
        </div>
        <div style={{ display: 'flex', gap: 12, alignItems: 'center' }} className="tabular-nums">
          <span style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)' }}>Pool ₹{fmt2(capitalPool)}</span>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.8125rem' }}>
            <input type="checkbox" checked={moduleOn} onChange={(e) => setModuleOn(e.target.checked)} />
            <span>{moduleOn ? 'Module ON' : 'Module OFF'}</span>
          </label>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12 }} className="tabular-nums">
        <div style={{ padding: 14, borderRadius: 12, backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>Capital Pool</div>
          <div style={{ fontSize: '1.25rem', fontWeight: 500, marginTop: 4 }}>₹{fmt2(capitalPool)}</div>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Free ₹{fmt2(capitalPool)}</div>
        </div>
        <div style={{ padding: 14, borderRadius: 12, backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>Active Strategies</div>
          <div style={{ fontSize: '1.25rem', fontWeight: 500, marginTop: 4 }}>{(orbEnabled ? 1 : 0) + (rangeEnabled ? 1 : 0)} / 2</div>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>5D Mode: {orbMode}</div>
        </div>
        <div style={{ padding: 14, borderRadius: 12, backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>Default Execution</div>
          <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
            {(['MANUAL', 'AUTO'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setExecMode(m)}
                style={{
                  flex: 1,
                  height: 28,
                  borderRadius: 6,
                  border: `1px solid ${execMode === m ? 'var(--border-strong)' : 'var(--border-subtle)'}`,
                  backgroundColor: execMode === m ? 'var(--bg-elevated)' : 'transparent',
                  color: 'var(--text-primary)',
                  fontSize: '0.75rem',
                }}
              >
                {m === 'MANUAL' ? 'Manual' : 'Auto'}
              </button>
            ))}
          </div>
        </div>
      </div>

      {statusMsg && (
        <div style={{ padding: '10px 12px', borderRadius: 8, border: '1px solid var(--border-strong)', backgroundColor: 'var(--bg-surface)', fontSize: '0.8125rem' }}>
          {statusMsg}
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 16 }} className="tabular-nums">
        {indices.map(({ symbol, chain, idx }) => {
          const scan = cbScan?.indices.find((i) => i.underlying === symbol);
          const spot = idx?.lastPrice ?? scan?.spot ?? chain?.spotPrice ?? 0;
          const chg = idx?.changePercent ?? 0;
          const bull = scan ? scan.recommendedType === OptionType.CE : chg >= 0;
          const optType = bull ? OptionType.CE : OptionType.PE;
          return (
            <Card key={symbol} title={`${symbol} Telemetry`} subtitle={`Spot ₹${fmt2(spot)} (${chg >= 0 ? '+' : ''}${chg.toFixed(2)}%)`}>
              <div style={{ display: 'grid', gap: 10, fontSize: '0.8125rem' }}>
                {scan && (
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, padding: 8, borderRadius: 6, backgroundColor: 'var(--bg-elevated)', fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                    <span>5D: {fmt2(scan.fiveDayLow)}–{fmt2(scan.fiveDayHigh)}</span>
                    <span>15m ORB: {fmt2(scan.orbLow)}–{fmt2(scan.orbHigh)}</span>
                    <span>Efficiency: <strong style={{ color: scan.efficiencyPass ? 'var(--bullish)' : 'var(--warning)' }}>{scan.efficiency}</strong> (min 0.35)</span>
                    <span>Bar Flips: <strong>{scan.barFlips}</strong> (max 3)</span>
                  </div>
                )}
                <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--text-secondary)' }}>
                  <span>MTF 5m/15m/1h: {scan ? `${scan.mtf.m5} · ${scan.mtf.m15} · ${scan.mtf.h1}` : bull ? '↑ ↑ ↑' : '↓ ↓ ↓'}</span>
                  <span>PCR {scan?.pcr ?? chain?.pcr ?? '—'}</span>
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    disabled={!moduleOn || !chain}
                    onClick={async () => {
                      for (const off of [-1, 0, 1]) {
                        await onDeployLeg(symbol, chain, off, optType);
                      }
                    }}
                    style={{
                      height: 32,
                      padding: '0 12px',
                      borderRadius: 8,
                      border: 'none',
                      backgroundColor: '#ededed',
                      color: '#141415',
                      fontWeight: 500,
                      fontSize: '0.8125rem',
                    }}
                  >
                    Deploy All 3 Legs ({optType})
                  </button>
                  {[-1, 0, 1].map((off) => {
                    const label = off === 0 ? 'ATM' : off === -1 ? (bull ? 'ITM1' : 'OTM1') : (bull ? 'OTM1' : 'ITM1');
                    return (
                      <button
                        key={off}
                        type="button"
                        disabled={!moduleOn || !chain}
                        onClick={() => void onDeployLeg(symbol, chain, off, optType)}
                        style={{
                          height: 32,
                          padding: '0 12px',
                          borderRadius: 8,
                          border: '1px solid var(--border-subtle)',
                          backgroundColor: 'var(--bg-elevated)',
                          color: 'var(--text-primary)',
                          fontSize: '0.8125rem',
                        }}
                      >
                        Buy {label} {optType}
                      </button>
                    );
                  })}
                </div>
              </div>
            </Card>
          );
        })}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 16 }}>
        <Card title="5-Day High/Low + 15m ORB" subtitle="3-leg ITM1 / ATM / OTM1 · 15% SL · 2.0 R:R">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', fontSize: '0.8125rem' }}>
            <span style={{ color: 'var(--text-secondary)' }}>Tiered 5D breakout with 15m opening range</span>
            <div style={{ display: 'inline-flex', gap: 10, alignItems: 'center' }}>
              <select
                value={orbMode}
                onChange={(e) => setOrbMode(e.target.value as 'TIERED' | 'HARD_1D' | 'HARD_5D')}
                style={{ height: 30, padding: '0 8px', borderRadius: 6, backgroundColor: 'var(--bg-elevated)', color: 'var(--text-primary)', border: '1px solid var(--border-subtle)', fontSize: '0.75rem' }}
              >
                <option value="TIERED">TIERED</option>
                <option value="HARD_1D">HARD_1D</option>
                <option value="HARD_5D">HARD_5D</option>
              </select>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <input type="checkbox" checked={orbEnabled} onChange={(e) => setOrbEnabled(e.target.checked)} />
                <span>{orbEnabled ? 'Active' : 'Paused'}</span>
              </label>
            </div>
          </div>
        </Card>
        <Card title="Intraday Movement & Range Detection" subtitle="MTF confirmation + sideways chop filter">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.8125rem' }}>
            <span style={{ color: 'var(--text-secondary)' }}>Tracks Day High/Low expansion with 15% hard SL</span>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <input type="checkbox" checked={rangeEnabled} onChange={(e) => setRangeEnabled(e.target.checked)} />
              <span>{rangeEnabled ? 'Active' : 'Paused'}</span>
            </label>
          </div>
        </Card>
      </div>
    </div>
  );
}
