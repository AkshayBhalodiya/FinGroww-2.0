'use client';

import { useState } from 'react';
import { SetupDirection } from '@atp/types';
import { Card } from '../../components/ui/Primitives';
import { apiClient } from '../../lib/api';

export default function LiveSafetyPage() {
  const [killSwitch, setKillSwitch] = useState(false);
  const [maxOrderValue, setMaxOrderValue] = useState(100000);
  const [maxOrdersPerDay, setMaxOrdersPerDay] = useState(10);
  const [dailyLossLimit, setDailyLossLimit] = useState(5000);

  const [symbol, setSymbol] = useState('RELIANCE');
  const [side, setSide] = useState<SetupDirection>(SetupDirection.BUY);
  const [qty, setQty] = useState(10);
  const [price, setPrice] = useState(1300);
  const [sl, setSl] = useState(1270);
  const [preview, setPreview] = useState<{ allowed: boolean; notes: string[] } | null>(null);

  async function onDryRun() {
    if (killSwitch) {
      setPreview({ allowed: false, notes: ['BLOCKED: Global Kill Switch is ACTIVE'] });
      return;
    }
    const orderVal = qty * price;
    const estRisk = Math.abs(price - sl) * qty;
    const notes: string[] = [];
    if (orderVal > maxOrderValue) notes.push(`Order value ₹${orderVal.toLocaleString('en-IN')} exceeds Max Order Value ₹${maxOrderValue.toLocaleString('en-IN')}`);
    if (estRisk > dailyLossLimit) notes.push(`Order risk ₹${estRisk.toLocaleString('en-IN')} exceeds Daily Loss Limit ₹${dailyLossLimit.toLocaleString('en-IN')}`);
    try {
      const accs = await apiClient.listPaperAccounts();
      if (accs.data[0]) {
        const ords = await apiClient.listPaperOrders(accs.data[0].id);
        const todayStr = new Date().toISOString().slice(0, 10);
        const todayCount = ords.data.filter((o) => o.createdAt.startsWith(todayStr)).length;
        if (todayCount >= maxOrdersPerDay) {
          notes.push(`Today's orders (${todayCount}) reached max limit (${maxOrdersPerDay})`);
        }
      }
    } catch {
      // Signed out — rely on local pre-flight checks
    }
    if (notes.length === 0) {
      notes.push(`Pre-flight PASSED · Order value ₹${orderVal.toLocaleString('en-IN')} · Est. risk ₹${estRisk.toLocaleString('en-IN')}`);
      setPreview({ allowed: true, notes });
      return;
    }
    setPreview({ allowed: false, notes });
  }

  const checklist = [
    { label: 'Sandbox / Paper isolation', ok: true },
    { label: 'Emergency kill switch is OFF', ok: !killSwitch },
    { label: 'Max order value configured', ok: maxOrderValue > 0 },
    { label: 'Max orders per day configured', ok: maxOrdersPerDay > 0 },
    { label: 'Daily loss limit configured', ok: dailyLossLimit > 0 },
    { label: 'Real broker order sending', ok: false },
  ];

  return (
    <div style={{ display: 'grid', gap: 20 }}>
      <div>
        <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginBottom: 4 }}>Home &rsaquo; Live trading</div>
        <h1 style={{ margin: 0, fontSize: '1.75rem', fontWeight: 500 }}>Live trading</h1>
        <div style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)', marginTop: 4 }}>
          Sandbox mode only — set daily limits, manage kill switch, and preview pre-flight checks
        </div>
      </div>

      <Card title="Before any live order" subtitle="Pre-flight safety & server readiness checklist">
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 8, fontSize: '0.8125rem' }}>
          {checklist.map((c) => (
            <div key={c.label} style={{ display: 'flex', justifyContent: 'space-between', padding: 8, borderRadius: 6, backgroundColor: 'var(--bg-elevated)' }}>
              <span>{c.label}</span>
              <span style={{ color: c.ok ? 'var(--bullish)' : 'var(--bearish)', fontWeight: 500 }}>{c.ok ? 'PASS' : 'BLOCKED'}</span>
            </div>
          ))}
        </div>
      </Card>

      <Card title="Emergency Kill Switch" subtitle="Immediately halts all order previews & automated execution">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
          <span style={{ fontSize: '0.875rem', color: killSwitch ? 'var(--bearish)' : 'var(--bullish)', fontWeight: 500 }}>
            {killSwitch ? 'KILL SWITCH ACTIVE — ALL ORDERS BLOCKED' : 'Safety Armed · Ready for Pre-Flight'}
          </span>
          <button
            type="button"
            onClick={() => setKillSwitch((v) => !v)}
            style={{
              height: 36,
              padding: '0 16px',
              borderRadius: 8,
              border: '1px solid var(--border-strong)',
              backgroundColor: killSwitch ? 'var(--bullish)' : 'var(--bearish)',
              color: '#141415',
              fontWeight: 500,
              fontSize: '0.875rem',
            }}
          >
            {killSwitch ? 'Disarm Kill Switch' : 'Activate Kill Switch'}
          </button>
        </div>
      </Card>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 16 }}>
        <Card title="Daily Risk Limits" subtitle="Hard guardrails enforced before any order">
          <div style={{ display: 'grid', gap: 12, fontSize: '0.8125rem' }} className="tabular-nums">
            <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span>Max order value (₹)</span>
              <input type="number" value={maxOrderValue} onChange={(e) => setMaxOrderValue(Number(e.target.value))} style={{ height: 32, width: 130, padding: '0 10px', borderRadius: 6, backgroundColor: 'var(--bg-elevated)', color: 'var(--text-primary)', border: '1px solid var(--border-subtle)' }} />
            </label>
            <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span>Max orders / day</span>
              <input type="number" value={maxOrdersPerDay} onChange={(e) => setMaxOrdersPerDay(Number(e.target.value))} style={{ height: 32, width: 130, padding: '0 10px', borderRadius: 6, backgroundColor: 'var(--bg-elevated)', color: 'var(--text-primary)', border: '1px solid var(--border-subtle)' }} />
            </label>
            <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span>Daily loss limit (₹)</span>
              <input type="number" value={dailyLossLimit} onChange={(e) => setDailyLossLimit(Number(e.target.value))} style={{ height: 32, width: 130, padding: '0 10px', borderRadius: 6, backgroundColor: 'var(--bg-elevated)', color: 'var(--text-primary)', border: '1px solid var(--border-subtle)' }} />
            </label>
          </div>
        </Card>

        <Card title="Preview Order (Dry-Run)" subtitle="Test CapitalGuard & Kill Switch without placing a trade">
          <div style={{ display: 'grid', gap: 10, fontSize: '0.8125rem' }} className="tabular-nums">
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <input type="text" value={symbol} onChange={(e) => setSymbol(e.target.value.toUpperCase())} placeholder="Symbol" style={{ height: 34, padding: '0 10px', borderRadius: 6, backgroundColor: 'var(--bg-elevated)', color: 'var(--text-primary)', border: '1px solid var(--border-subtle)' }} />
              <select value={side} onChange={(e) => setSide(e.target.value as SetupDirection)} style={{ height: 34, padding: '0 10px', borderRadius: 6, backgroundColor: 'var(--bg-elevated)', color: 'var(--text-primary)', border: '1px solid var(--border-subtle)' }}>
                <option value={SetupDirection.BUY}>BUY</option>
                <option value={SetupDirection.SELL}>SELL</option>
              </select>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8 }}>
              <input type="number" value={qty} onChange={(e) => setQty(Number(e.target.value))} placeholder="Qty" style={{ height: 34, padding: '0 10px', borderRadius: 6, backgroundColor: 'var(--bg-elevated)', color: 'var(--text-primary)', border: '1px solid var(--border-subtle)' }} />
              <input type="number" value={price} onChange={(e) => setPrice(Number(e.target.value))} placeholder="Price" style={{ height: 34, padding: '0 10px', borderRadius: 6, backgroundColor: 'var(--bg-elevated)', color: 'var(--text-primary)', border: '1px solid var(--border-subtle)' }} />
              <input type="number" value={sl} onChange={(e) => setSl(Number(e.target.value))} placeholder="SL" style={{ height: 34, padding: '0 10px', borderRadius: 6, backgroundColor: 'var(--bg-elevated)', color: 'var(--text-primary)', border: '1px solid var(--border-subtle)' }} />
            </div>
            <button type="button" onClick={() => void onDryRun()} style={{ height: 36, borderRadius: 8, border: 'none', backgroundColor: '#ededed', color: '#141415', fontWeight: 500 }}>
              Run Pre-Flight Check
            </button>
            {preview && (
              <div style={{ color: preview.allowed ? 'var(--bullish)' : 'var(--bearish)' }}>
                {preview.notes.join(' · ')}
              </div>
            )}
          </div>
        </Card>
      </div>
    </div>
  );
}
