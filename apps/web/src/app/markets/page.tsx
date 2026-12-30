'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';
import { SetupDirection } from '@atp/types';
import { Card } from '../../components/ui/Primitives';
import { useLiveMarket } from '../../components/AppShell';
import { apiClient } from '../../lib/api';

function fmt2(n: number): string {
  return n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export default function MarketsPage() {
  const { overview } = useLiveMarket();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'ALL' | 'NIFTY50' | 'BANKNIFTY' | 'SENSEX' | 'FNO'>('ALL');
  const [selectedSym, setSelectedSym] = useState<string | null>(null);
  const [side, setSide] = useState<SetupDirection>(SetupDirection.BUY);
  const [product, setProduct] = useState<'NRML' | 'MIS'>('NRML');
  const [qty, setQty] = useState(1);
  const [sl, setSl] = useState('');
  const [target, setTarget] = useState('');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [placing, setPlacing] = useState(false);

  const rows = useMemo(() => {
    const stocks = overview?.stocks ?? [];
    const q = search.trim().toUpperCase();
    return stocks
      .filter((s) => {
        if (filter !== 'ALL' && !s.indices.includes(filter)) return false;
        if (q && !s.symbol.toUpperCase().includes(q)) return false;
        return true;
      })
      .slice(0, 60);
  }, [overview, search, filter]);

  const activeRow = useMemo(
    () => (overview?.stocks ?? []).find((s) => s.symbol === selectedSym) ?? null,
    [overview, selectedSym],
  );

  async function onPlaceOrder() {
    if (!activeRow) return;
    setPlacing(true);
    setStatusMsg(null);
    try {
      const accRes = await apiClient.listPaperAccounts();
      let acc = accRes.data[0];
      if (!acc) acc = (await apiClient.createPaperAccount('Virtual Desk', 100000)).data;
      const res = await apiClient.submitPaperOrder({
        accountId: acc.id,
        symbol: activeRow.symbol,
        side,
        orderType: 'MARKET',
        quantity: qty,
        requestedPrice: activeRow.lastPrice,
        stopLoss: Number(sl) > 0 ? Number(sl) : undefined,
        targetPrice: Number(target) > 0 ? Number(target) : undefined,
        trailingSl: Number(sl) > 0,
        clientOrderId: `mkt-${activeRow.symbol}-${Date.now()}`,
      });
      setStatusMsg(`${product} ${side} ${activeRow.symbol} x${qty} ${res.data.status} @ ₹${fmt2(res.data.fillPrice ?? activeRow.lastPrice)}`);
    } catch (err) {
      setStatusMsg(`Error: ${(err as Error).message}`);
    } finally {
      setPlacing(false);
    }
  }

  return (
    <div style={{ display: 'grid', gap: 20 }}>
      <div>
        <h1 style={{ margin: 0, fontSize: '1.75rem', fontWeight: 500 }}>Markets &amp; Execution</h1>
        <div style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)', marginTop: 4 }}>
          Live NSE equities &amp; F&amp;O universe — press Buy or Sell to trade immediately or open Details for charts
        </div>
      </div>

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <input
          type="text"
          placeholder="Search symbol (e.g. RELIANCE, TCS)"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          style={{
            height: 36,
            width: 240,
            padding: '0 12px',
            borderRadius: 8,
            backgroundColor: 'var(--bg-elevated)',
            color: 'var(--text-primary)',
            border: '1px solid var(--border-subtle)',
            fontSize: '0.875rem',
          }}
        />
        {(['ALL', 'NIFTY50', 'BANKNIFTY', 'SENSEX', 'FNO'] as const).map((f) => (
          <button
            key={f}
            type="button"
            onClick={() => setFilter(f)}
            style={{
              height: 36,
              padding: '0 12px',
              borderRadius: 8,
              border: `1px solid ${filter === f ? 'var(--border-strong)' : 'var(--border-subtle)'}`,
              backgroundColor: filter === f ? 'var(--bg-elevated)' : 'transparent',
              color: filter === f ? 'var(--text-primary)' : 'var(--text-secondary)',
              fontSize: '0.8125rem',
            }}
          >
            {f}
          </button>
        ))}
      </div>

      {statusMsg && (
        <div style={{ padding: '10px 12px', borderRadius: 8, border: '1px solid var(--border-strong)', backgroundColor: 'var(--bg-surface)', fontSize: '0.8125rem' }}>
          {statusMsg}
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: activeRow ? 'minmax(0, 1fr) 320px' : '1fr', gap: 16, alignItems: 'start' }}>
        <Card title={`Contracts (${rows.length})`} subtitle="Live quotes via WebSocket">
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8125rem' }} className="tabular-nums">
              <thead>
                <tr style={{ borderBottom: '1px solid var(--border-subtle)', color: 'var(--text-secondary)' }}>
                  <th style={{ padding: 8, textAlign: 'left', fontWeight: 500 }}>SYMBOL</th>
                  <th style={{ padding: 8, textAlign: 'left', fontWeight: 500 }}>SECTOR</th>
                  <th style={{ padding: 8, textAlign: 'right', fontWeight: 500 }}>LAST PRICE</th>
                  <th style={{ padding: 8, textAlign: 'right', fontWeight: 500 }}>CHANGE</th>
                  <th style={{ padding: 8, textAlign: 'right', fontWeight: 500 }}>ACTIONS</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.symbol} style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                    <td style={{ padding: 8, fontWeight: 500 }}>{r.symbol}</td>
                    <td style={{ padding: 8, color: 'var(--text-secondary)' }}>{r.sector ?? 'Equity'}</td>
                    <td style={{ padding: 8, textAlign: 'right' }}>₹{fmt2(r.lastPrice)}</td>
                    <td style={{ padding: 8, textAlign: 'right', color: r.changePercent >= 0 ? 'var(--bullish)' : 'var(--bearish)' }}>
                      {r.changePercent >= 0 ? '+' : ''}{r.changePercent.toFixed(2)}%
                    </td>
                    <td style={{ padding: 8, textAlign: 'right', whiteSpace: 'nowrap' }}>
                      <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
                        <button
                          type="button"
                          onClick={() => { setSelectedSym(r.symbol); setSide(SetupDirection.BUY); setQty(1); setStatusMsg(null); }}
                          style={{ padding: '3px 8px', borderRadius: 4, border: '1px solid var(--border-subtle)', backgroundColor: 'rgba(76,195,138,0.12)', color: 'var(--bullish)', fontSize: '0.75rem' }}
                        >
                          Buy
                        </button>
                        <button
                          type="button"
                          onClick={() => { setSelectedSym(r.symbol); setSide(SetupDirection.SELL); setQty(1); setStatusMsg(null); }}
                          style={{ padding: '3px 8px', borderRadius: 4, border: '1px solid var(--border-subtle)', backgroundColor: 'rgba(229,72,77,0.12)', color: 'var(--bearish)', fontSize: '0.75rem' }}
                        >
                          Sell
                        </button>
                        <Link href={`/chart/${encodeURIComponent(r.symbol)}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 2, color: 'var(--text-secondary)', fontSize: '0.75rem', textDecoration: 'none' }}>
                          Details <ArrowUpRight size={12} strokeWidth={1.5} />
                        </Link>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        {activeRow && (
          <Card title={`${activeRow.symbol} · NSE`} subtitle={`LTP ₹${fmt2(activeRow.lastPrice)} (${activeRow.changePercent >= 0 ? '+' : ''}${activeRow.changePercent.toFixed(2)}%)`}>
            <div style={{ display: 'grid', gap: 10, fontSize: '0.8125rem' }} className="tabular-nums">
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                {[SetupDirection.BUY, SetupDirection.SELL].map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setSide(s)}
                    style={{
                      height: 32,
                      borderRadius: 6,
                      border: `1px solid ${side === s ? 'var(--border-strong)' : 'var(--border-subtle)'}`,
                      backgroundColor: side === s ? (s === SetupDirection.BUY ? 'rgba(76,195,138,0.16)' : 'rgba(229,72,77,0.16)') : 'transparent',
                      color: s === SetupDirection.BUY ? 'var(--bullish)' : 'var(--bearish)',
                      fontWeight: 500,
                    }}
                  >
                    {s}
                  </button>
                ))}
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                {(['NRML', 'MIS'] as const).map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setProduct(p)}
                    style={{
                      height: 30,
                      borderRadius: 6,
                      border: `1px solid ${product === p ? 'var(--border-strong)' : 'var(--border-subtle)'}`,
                      backgroundColor: product === p ? 'var(--bg-elevated)' : 'transparent',
                      color: 'var(--text-primary)',
                      fontSize: '0.75rem',
                    }}
                  >
                    {p === 'NRML' ? 'Carry forward' : 'Intraday (MIS)'}
                  </button>
                ))}
              </div>
              <label style={{ display: 'grid', gap: 4, color: 'var(--text-secondary)' }}>
                <span>Qty</span>
                <input type="number" min={1} value={qty} onChange={(e) => setQty(Math.max(1, Number(e.target.value)))} style={{ height: 34, padding: '0 10px', borderRadius: 6, backgroundColor: 'var(--bg-elevated)', color: 'var(--text-primary)', border: '1px solid var(--border-subtle)' }} />
              </label>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <label style={{ display: 'grid', gap: 4, color: 'var(--text-secondary)' }}>
                  <span>SL (opt)</span>
                  <input type="number" value={sl} onChange={(e) => setSl(e.target.value)} style={{ height: 34, padding: '0 10px', borderRadius: 6, backgroundColor: 'var(--bg-elevated)', color: 'var(--text-primary)', border: '1px solid var(--border-subtle)' }} />
                </label>
                <label style={{ display: 'grid', gap: 4, color: 'var(--text-secondary)' }}>
                  <span>Target (opt)</span>
                  <input type="number" value={target} onChange={(e) => setTarget(e.target.value)} style={{ height: 34, padding: '0 10px', borderRadius: 6, backgroundColor: 'var(--bg-elevated)', color: 'var(--text-primary)', border: '1px solid var(--border-subtle)' }} />
                </label>
              </div>
              <div style={{ color: 'var(--text-secondary)', display: 'flex', justifyContent: 'space-between' }}>
                <span>Est. value</span>
                <span>₹{fmt2(activeRow.lastPrice * qty)}</span>
              </div>
              <button
                type="button"
                disabled={placing}
                onClick={() => void onPlaceOrder()}
                style={{ height: 36, borderRadius: 8, border: 'none', backgroundColor: '#ededed', color: '#141415', fontWeight: 500 }}
              >
                {placing ? 'Placing...' : `Place ${side}`}
              </button>
            </div>
          </Card>
        )}
      </div>
    </div>
  );
}
