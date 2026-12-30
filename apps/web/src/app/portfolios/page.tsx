'use client';

import { useEffect, useState } from 'react';
import { PaperAccountDto } from '@atp/types';
import { Card, LoadingState } from '../../components/ui/Primitives';
import { apiClient } from '../../lib/api';

function fmt2(n: number): string {
  return n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

const PRESETS = [
  { label: '₹1L Desk', amount: 100000 },
  { label: '₹5L Desk', amount: 500000 },
  { label: '₹10L Desk', amount: 1000000 },
  { label: '₹25L Desk', amount: 2500000 },
];

export default function PortfoliosManagerPage() {
  const [accounts, setAccounts] = useState<PaperAccountDto[]>([]);
  const [name, setName] = useState('');
  const [balance, setBalance] = useState(500000);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);

  async function load() {
    try {
      const res = await apiClient.listPaperAccounts();
      setAccounts(res.data);
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function onCreate(customName: string, initialBalance: number) {
    setCreating(true);
    try {
      await apiClient.createPaperAccount(customName || 'Trading Portfolio', initialBalance);
      setName('');
      await load();
    } finally {
      setCreating(false);
    }
  }

  return (
    <div style={{ display: 'grid', gap: 20 }}>
      <div>
        <h1 style={{ margin: 0, fontSize: '1.75rem', fontWeight: 500 }}>Portfolios (Multi-Sandbox Manager)</h1>
        <div style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)', marginTop: 4 }}>
          Isolated virtual paper desks with independent cash balances, charges, and P&amp;L
        </div>
      </div>

      <Card title="Quick-Create Portfolio" subtitle="Start a new sandbox desk with preset capital">
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          {PRESETS.map((p) => (
            <button
              key={p.label}
              type="button"
              disabled={creating}
              onClick={() => void onCreate(p.label, p.amount)}
              style={{
                height: 36,
                padding: '0 14px',
                borderRadius: 8,
                border: '1px solid var(--border-subtle)',
                backgroundColor: 'var(--bg-elevated)',
                color: 'var(--text-primary)',
                fontSize: '0.8125rem',
                fontWeight: 500,
              }}
            >
              + {p.label}
            </button>
          ))}
          <input
            type="text"
            placeholder="Custom name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            style={{ height: 36, padding: '0 10px', borderRadius: 8, backgroundColor: 'var(--bg-elevated)', color: 'var(--text-primary)', border: '1px solid var(--border-subtle)', fontSize: '0.8125rem' }}
          />
          <input
            type="number"
            min={10000}
            step={50000}
            value={balance}
            onChange={(e) => setBalance(Math.max(10000, Number(e.target.value)))}
            style={{ height: 36, width: 130, padding: '0 10px', borderRadius: 8, backgroundColor: 'var(--bg-elevated)', color: 'var(--text-primary)', border: '1px solid var(--border-subtle)', fontSize: '0.8125rem' }}
          />
          <button
            type="button"
            disabled={creating}
            onClick={() => void onCreate(name || 'Custom Desk', balance)}
            style={{ height: 36, padding: '0 16px', borderRadius: 8, border: 'none', backgroundColor: '#ededed', color: '#141415', fontWeight: 500, fontSize: '0.8125rem' }}
          >
            Create
          </button>
        </div>
      </Card>

      {loading ? (
        <LoadingState label="Loading portfolios" />
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 16 }} className="tabular-nums">
          {accounts.map((a) => (
            <Card key={a.id} title={a.name} subtitle={`Initial ₹${fmt2(a.initialBalance)}`}>
              <div style={{ display: 'grid', gap: 6, fontSize: '0.8125rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--text-secondary)' }}>Available Cash</span>
                  <span style={{ fontWeight: 500 }}>₹{fmt2(a.cashBalance)}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--text-secondary)' }}>Realized P&amp;L</span>
                  <span style={{ fontWeight: 500, color: a.realizedPnl >= 0 ? 'var(--bullish)' : 'var(--bearish)' }}>
                    {a.realizedPnl >= 0 ? '+' : ''}₹{fmt2(a.realizedPnl)}
                  </span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--text-secondary)' }}>Charges Paid</span>
                  <span>₹{fmt2(a.totalChargesPaid)}</span>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
