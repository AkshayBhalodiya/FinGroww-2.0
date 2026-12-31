'use client';

import { useEffect, useMemo, useState } from 'react';
import { OptionChainSnapshotDto, OptionType, PaperOrderDto, PaperPositionDto, SetupDirection } from '@atp/types';
import { Card } from '../../components/ui/Primitives';
import { useLiveMarket } from '../../components/AppShell';
import { apiClient, submitOrderWithConfirm } from '../../lib/api';

function fmt2(n: number): string {
  return n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function isZthWindowOpen(): { open: boolean; label: string } {
  const ist = new Date(Date.now() + 5.5 * 3600 * 1000);
  const day = ist.getUTCDay();
  const mins = ist.getUTCHours() * 60 + ist.getUTCMinutes();
  if (day === 0 || day === 6) return { open: false, label: 'Weekend · ZTH window 09:20–14:40 IST' };
  if (mins >= 9 * 60 + 20 && mins <= 14 * 60 + 40) return { open: true, label: 'ZTH Active Window (09:20–14:40 IST)' };
  return { open: false, label: 'Outside ZTH Window (09:20–14:40 IST)' };
}

export default function AiZthPage() {
  const { overview } = useLiveMarket();
  const [enabled, setEnabled] = useState(true);
  const [capitalCap, setCapitalCap] = useState(200000);
  const [tab, setTab] = useState<'DESK' | 'SCANS' | 'HISTORY' | 'SETTINGS'>('DESK');
  const [modules, setModules] = useState({ writerSqueeze: true, expiryWallTrap: true, gammaSqueeze: false });
  const [breakoutSlPct, setBreakoutSlPct] = useState(45);
  const [trapSlPct, setTrapSlPct] = useState(55);
  const [niftyChain, setNiftyChain] = useState<OptionChainSnapshotDto | null>(null);
  const [bankChain, setBankChain] = useState<OptionChainSnapshotDto | null>(null);
  const [zthScan, setZthScan] = useState<Awaited<ReturnType<typeof apiClient.scanZth>>['data'] | null>(null);
  const [orders, setOrders] = useState<PaperOrderDto[]>([]);
  const [positions, setPositions] = useState<PaperPositionDto[]>([]);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const windowStatus = isZthWindowOpen();

  useEffect(() => {
    let alive = true;
    const load = async () => {
      const [n, b, z] = await Promise.all([
        apiClient.getOptionChain('NIFTY', undefined, 5).then((r) => r.data).catch(() => null),
        apiClient.getOptionChain('BANKNIFTY', undefined, 5).then((r) => r.data).catch(() => null),
        apiClient.scanZth().then((r) => r.data).catch(() => null),
      ]);
      if (!alive) return;
      if (n) setNiftyChain(n);
      if (b) setBankChain(b);
      if (z) setZthScan(z);

      try {
        const accRes = await apiClient.listPaperAccounts();
        const acc = accRes.data[0];
        if (acc && alive) {
          const [ordRes, posRes] = await Promise.all([
            apiClient.listPaperOrders(acc.id),
            apiClient.listPaperPositions(acc.id),
          ]);
          if (!alive) return;
          setOrders(ordRes.data.filter((o) => o.symbol.startsWith('NIFTY-') || o.symbol.startsWith('BANKNIFTY-')));
          setPositions(posRes.data.filter((p) => p.quantity > 0 && (p.symbol.startsWith('NIFTY-') || p.symbol.startsWith('BANKNIFTY-'))));
        }
      } catch {
        // Signed out
      }
    };
    void load();
    const timer = setInterval(() => void load(), 10_000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, []);

  const zthCandidates = useMemo(() => {
    const pickFromChain = (chain: OptionChainSnapshotDto | null, idxName: string) => {
      if (!chain || chain.strikes.length === 0) return null;
      const pcrBullish = chain.pcr >= 1.05;
      const optionType = pcrBullish ? OptionType.CE : OptionType.PE;
      const targetOffset = pcrBullish ? 100 : -100;
      const targetStrike = chain.spotPrice + targetOffset;
      const row = [...chain.strikes].sort((a, b) => Math.abs(a.strike - targetStrike) - Math.abs(b.strike - targetStrike))[0];
      const leg = optionType === OptionType.CE ? row?.ce : row?.pe;
      if (!row || !leg) return null;
      return {
        underlying: idxName,
        spot: chain.spotPrice,
        pcr: chain.pcr,
        expiry: chain.expiry,
        strike: row.strike,
        optionType,
        ltp: leg.ltp,
        lotSize: chain.lotSize ?? (idxName === 'NIFTY' ? 65 : 30),
        sl: Math.max(0.5, Math.round(leg.ltp * 0.65 * 100) / 100),
        t1: Math.round(leg.ltp * 1.6 * 100) / 100,
        t2: Math.round(leg.ltp * 2.4 * 100) / 100,
      };
    };
    return [pickFromChain(niftyChain, 'NIFTY'), pickFromChain(bankChain, 'BANKNIFTY')].filter(
      (x): x is NonNullable<typeof x> => x !== null,
    );
  }, [niftyChain, bankChain]);

  async function onEnterZth(c: (typeof zthCandidates)[number]) {
    setStatusMsg(null);
    try {
      const accRes = await apiClient.listPaperAccounts();
      let acc = accRes.data[0];
      if (!acc) acc = (await apiClient.createPaperAccount('Virtual Desk', 100000)).data;
      const contractSym = `${c.underlying}-${c.expiry.replace(/-/g, '')}-${c.strike}-${c.optionType}`;
      const res = await submitOrderWithConfirm({
        accountId: acc.id,
        symbol: contractSym,
        side: SetupDirection.BUY,
        orderType: 'MARKET',
        quantity: c.lotSize,
        requestedPrice: c.ltp,
        stopLoss: c.sl,
        targetPrice: c.t1,
        trailingSl: true,
        clientOrderId: `zth-${contractSym}-${Date.now()}`,
      });
      setStatusMsg(`ZTH order ${res.data.status}: ${contractSym} x${c.lotSize} @ ₹${fmt2(res.data.fillPrice ?? c.ltp)}`);
    } catch (err) {
      setStatusMsg(`Error: ${(err as Error).message}`);
    }
  }

  return (
    <div style={{ display: 'grid', gap: 20 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 6 }}>
            <span style={{ fontSize: '0.6875rem', padding: '2px 8px', borderRadius: 999, backgroundColor: 'rgba(192,132,252,0.14)', color: '#c084fc', fontWeight: 500 }}>AI - ZTH</span>
            <span style={{ fontSize: '0.6875rem', padding: '2px 8px', borderRadius: 999, border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)' }}>High-Conviction Index Options Add-On</span>
          </div>
          <h1 style={{ margin: 0, fontSize: '1.75rem', fontWeight: 500 }}>AI - ZTH (Zero-to-Hero)</h1>
          <div style={{ fontSize: '0.8125rem', color: windowStatus.open ? 'var(--bullish)' : 'var(--text-secondary)', marginTop: 4 }}>
            {windowStatus.label} · Isolated NIFTY &amp; BANKNIFTY asymmetric option engine
          </div>
        </div>
        <div style={{ display: 'flex', gap: 12, alignItems: 'center' }} className="tabular-nums">
          <span style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)' }}>Cap ₹{fmt2(capitalCap)}</span>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.8125rem' }}>
            <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
            <span>{enabled ? 'ON · Auto Execute' : 'Engine OFF'}</span>
          </label>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12 }} className="tabular-nums">
        <div style={{ padding: 14, borderRadius: 12, backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>CAPITAL CAP</div>
          <div style={{ fontSize: '1.25rem', fontWeight: 500, marginTop: 4 }}>₹{fmt2(capitalCap)}</div>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Open {positions.length} positions</div>
        </div>
        <div style={{ padding: 14, borderRadius: 12, backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>CANDIDATES</div>
          <div style={{ fontSize: '1.25rem', fontWeight: 500, marginTop: 4 }}>{zthCandidates.length} setups</div>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>NIFTY &amp; BANKNIFTY</div>
        </div>
        <div style={{ padding: 14, borderRadius: 12, backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>ZTH ORDERS</div>
          <div style={{ fontSize: '1.25rem', fontWeight: 500, marginTop: 4 }}>{orders.length}</div>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Filled {orders.filter((o) => o.status === 'FILLED').length}</div>
        </div>
        <div style={{ padding: 14, borderRadius: 12, backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>SL GUARDRAIL</div>
          <div style={{ fontSize: '1.25rem', fontWeight: 500, marginTop: 4 }}>{breakoutSlPct}% / {trapSlPct}%</div>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Breakout / Trap SL</div>
        </div>
      </div>

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {(['DESK', 'SCANS', 'HISTORY', 'SETTINGS'] as const).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            style={{
              height: 32,
              padding: '0 12px',
              borderRadius: 8,
              border: `1px solid ${tab === t ? 'var(--border-strong)' : 'var(--border-subtle)'}`,
              backgroundColor: tab === t ? 'var(--bg-elevated)' : 'transparent',
              color: tab === t ? 'var(--text-primary)' : 'var(--text-secondary)',
              fontSize: '0.8125rem',
            }}
          >
            {t === 'DESK' ? 'Live Desk' : t === 'SCANS' ? 'Scans & Rejections' : t === 'HISTORY' ? 'Tips & Trade History' : 'Settings'}
          </button>
        ))}
      </div>

      {tab === 'SCANS' && (
        <Card title="ZTH Window & Rejection Gate Telemetry" subtitle={zthScan?.windowLabel ?? windowStatus.label}>
          <div style={{ display: 'grid', gap: 10, fontSize: '0.8125rem' }}>
            {(zthScan?.scans ?? []).map((s, i) => (
              <div key={`${s.symbol}-${i}`} style={{ display: 'flex', justifyContent: 'space-between', padding: 8, borderRadius: 6, backgroundColor: 'var(--bg-elevated)' }}>
                <span><strong style={{ fontWeight: 500 }}>{s.symbol}</strong> · <span style={{ color: s.status === 'READY' ? 'var(--bullish)' : 'var(--warning)' }}>{s.status}</span></span>
                <span style={{ color: 'var(--text-secondary)' }}>{s.reason}</span>
              </div>
            ))}
            <div style={{ color: 'var(--text-secondary)', marginTop: 4 }}>
              • Active Window: 09:20–14:40 IST · Writer Squeeze: {modules.writerSqueeze ? 'ON' : 'OFF'} (SL {breakoutSlPct}%) · Expiry Wall Trap: {modules.expiryWallTrap ? 'ON' : 'OFF'} (SL {trapSlPct}%)
            </div>
          </div>
        </Card>
      )}

      {statusMsg && (
        <div style={{ padding: '10px 12px', borderRadius: 8, border: '1px solid var(--border-strong)', backgroundColor: 'var(--bg-surface)', fontSize: '0.8125rem' }}>
          {statusMsg}
        </div>
      )}

      {tab === 'DESK' && (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 16 }} className="tabular-nums">
            {zthCandidates.map((c) => {
              const liveIdx = overview?.indices.find((i) => i.symbol === c.underlying);
              const scanIdx = zthScan?.indices.find((i) => i.underlying === c.underlying);
              const spot = liveIdx?.lastPrice ?? scanIdx?.spot ?? c.spot;
              return (
                <Card
                  key={c.underlying}
                  title={`${c.underlying} ZTH Setup`}
                  subtitle={`Spot ₹${fmt2(spot)} · VWAP ${scanIdx?.vwap ? `₹${fmt2(scanIdx.vwap)}` : '—'} · PCR ${scanIdx?.pcr ?? c.pcr} · ${scanIdx?.status ?? 'SCANNING'}`}
                >
                  <div style={{ display: 'grid', gap: 10, fontSize: '0.8125rem' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                      <span style={{ fontSize: '1rem', fontWeight: 500 }}>{c.strike} {c.optionType}</span>
                      <span style={{ fontSize: '1rem', fontWeight: 500, color: 'var(--bullish)' }}>₹{fmt2(c.ltp)}</span>
                    </div>
                    <div style={{ color: 'var(--text-secondary)' }}>
                      Lot {c.lotSize} · Value ₹{fmt2(c.ltp * c.lotSize)}
                    </div>
                    <div style={{ display: 'flex', gap: 16 }}>
                      <span style={{ color: 'var(--bearish)' }}>SL ₹{fmt2(c.sl)}</span>
                      <span style={{ color: 'var(--bullish)' }}>T1 ₹{fmt2(c.t1)} · T2 ₹{fmt2(c.t2)}</span>
                    </div>
                    <button
                      type="button"
                      disabled={!enabled}
                      onClick={() => void onEnterZth(c)}
                      style={{
                        height: 36,
                        borderRadius: 8,
                        border: 'none',
                        backgroundColor: '#ededed',
                        color: '#141415',
                        fontWeight: 500,
                        fontSize: '0.875rem',
                      }}
                    >
                      Paper Buy 1 Lot ({c.lotSize} qty)
                    </button>
                  </div>
                </Card>
              );
            })}
          </div>

          <Card title="Open ZTH Runners" subtitle={`${positions.length} active index option positions`}>
            {positions.length === 0 ? (
              <div style={{ color: 'var(--text-muted)', fontSize: '0.8125rem' }}>No open index option positions.</div>
            ) : (
              <div style={{ display: 'grid', gap: 8 }} className="tabular-nums">
                {positions.map((p) => {
                  const ltp = p.lastPrice ?? p.averagePrice;
                  const pnl = (ltp - p.averagePrice) * p.quantity;
                  return (
                    <div key={p.symbol} style={{ display: 'flex', justifyContent: 'space-between', padding: 12, borderRadius: 8, backgroundColor: 'var(--bg-elevated)', fontSize: '0.8125rem' }}>
                      <span style={{ fontWeight: 500 }}>{p.symbol} · {p.quantity} qty</span>
                      <span>Avg ₹{fmt2(p.averagePrice)} · LTP ₹{fmt2(ltp)}</span>
                      <span style={{ color: pnl >= 0 ? 'var(--bullish)' : 'var(--bearish)', fontWeight: 500 }}>
                        {pnl >= 0 ? '+' : ''}₹{fmt2(pnl)}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        </>
      )}

      {tab === 'HISTORY' && (
        <Card title="ZTH Order History" subtitle={`${orders.length} index derivative orders`}>
          {orders.length === 0 ? (
            <div style={{ color: 'var(--text-muted)', fontSize: '0.8125rem' }}>No ZTH orders yet.</div>
          ) : (
            <div style={{ display: 'grid', gap: 8 }} className="tabular-nums">
              {orders.map((o) => (
                <div key={o.id} style={{ display: 'flex', justifyContent: 'space-between', padding: 10, borderRadius: 8, backgroundColor: 'var(--bg-elevated)', fontSize: '0.8125rem' }}>
                  <span>{o.symbol} · {o.side} x{o.quantity}</span>
                  <span>₹{fmt2(o.fillPrice ?? o.requestedPrice)} · {o.status}</span>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {tab === 'SETTINGS' && (
        <Card title="ZTH Modules & SL Caps" subtitle="Isolated risk pool for asymmetric expiry-window trades">
          <div style={{ display: 'grid', gap: 14, fontSize: '0.8125rem' }}>
            <div style={{ display: 'grid', gap: 8 }}>
              <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <input type="checkbox" checked={modules.writerSqueeze} onChange={(e) => setModules((m) => ({ ...m, writerSqueeze: e.target.checked }))} />
                <span>Index Writer-Squeeze Breakout (VWAP + EMA 9/21 + ORB)</span>
              </label>
              <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <input type="checkbox" checked={modules.expiryWallTrap} onChange={(e) => setModules((m) => ({ ...m, expiryWallTrap: e.target.checked }))} />
                <span>Expiry Wall Trap — Exhaustion Reversal (ATM OI wall &gt;= 12% buildup)</span>
              </label>
              <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <input type="checkbox" checked={modules.gammaSqueeze} onChange={(e) => setModules((m) => ({ ...m, gammaSqueeze: e.target.checked }))} />
                <span>Afternoon Gamma Squeeze (12:45+ · High Risk)</span>
              </label>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12, maxWidth: 600 }}>
              <label style={{ display: 'grid', gap: 4, color: 'var(--text-secondary)' }}>
                <span>Capital Pool (₹)</span>
                <input type="number" min={10000} step={10000} value={capitalCap} onChange={(e) => setCapitalCap(Math.max(10000, Number(e.target.value)))} style={{ height: 34, padding: '0 10px', borderRadius: 8, backgroundColor: 'var(--bg-elevated)', color: 'var(--text-primary)', border: '1px solid var(--border-subtle)' }} />
              </label>
              <label style={{ display: 'grid', gap: 4, color: 'var(--text-secondary)' }}>
                <span>Breakout SL Cap (%)</span>
                <input type="number" min={15} max={60} value={breakoutSlPct} onChange={(e) => setBreakoutSlPct(Number(e.target.value))} style={{ height: 34, padding: '0 10px', borderRadius: 8, backgroundColor: 'var(--bg-elevated)', color: 'var(--text-primary)', border: '1px solid var(--border-subtle)' }} />
              </label>
              <label style={{ display: 'grid', gap: 4, color: 'var(--text-secondary)' }}>
                <span>Trap SL Cap (%)</span>
                <input type="number" min={20} max={70} value={trapSlPct} onChange={(e) => setTrapSlPct(Number(e.target.value))} style={{ height: 34, padding: '0 10px', borderRadius: 8, backgroundColor: 'var(--bg-elevated)', color: 'var(--text-primary)', border: '1px solid var(--border-subtle)' }} />
              </label>
            </div>
          </div>
        </Card>
      )}
    </div>
  );
}
