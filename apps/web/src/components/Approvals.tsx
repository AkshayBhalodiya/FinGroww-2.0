'use client';

import { useEffect, useState } from 'react';
import { PaperProposalDto, paperSymbolLabel } from '@atp/types';
import { Card } from './ui/Primitives';
import { apiClient } from '../lib/api';

const money = (n: number) => `₹${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const price = (n: number | undefined) => (n === undefined ? '—' : money(n));
const button = { height: 32, padding: '0 12px', borderRadius: 8, border: '1px solid var(--border-subtle)', backgroundColor: 'var(--bg-elevated)', color: 'var(--text-primary)', fontSize: '0.8125rem' } as const;
const line = { borderBottom: '1px solid var(--border-subtle)' } as const;
const cell = (right = true) => ({ padding: 8, textAlign: right ? 'right' : 'left' }) as const;

/** Auto-trade buys parked until the owner says yes or no. Hidden when there are none. */
export function Approvals({ accountId, busy, run }: { accountId: string; busy: boolean; run: (action: () => Promise<string>) => Promise<void> }) {
  const [waiting, setWaiting] = useState<PaperProposalDto[]>([]);

  // `busy` flips after every action, which refreshes the list.
  useEffect(() => {
    const load = () => void apiClient.listPaperProposals(accountId).then((res) => setWaiting(res.data)).catch(() => {});
    load();
    const timer = setInterval(load, 15_000);
    return () => clearInterval(timer);
  }, [accountId, busy]);

  if (waiting.length === 0) return null;
  const decide = (p: PaperProposalDto, approve: boolean) =>
    void run(async () => {
      await apiClient.decidePaperProposal(p.id, approve);
      return approve ? `Bought ${paperSymbolLabel(p.symbol)}.` : `Dropped ${paperSymbolLabel(p.symbol)}.`;
    });

  return (
    <Card title={`Waiting for your approval (${waiting.length})`} subtitle="Approve buys at the current price. Good for today only.">
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8125rem', whiteSpace: 'nowrap' }} className="tabular-nums">
          <thead>
            <tr style={{ ...line, color: 'var(--text-secondary)' }}>
              {['Symbol', 'Qty', 'Price then', 'Stop-loss', 'Target', ''].map((label, i) => <th key={label} style={cell(i > 0)}>{label}</th>)}
            </tr>
          </thead>
          <tbody>
            {waiting.map((p) => (
              <tr key={p.id} style={line}>
                <td style={{ ...cell(false), fontWeight: 500 }}>{paperSymbolLabel(p.symbol)}</td>
                <td style={cell()}>{p.quantity}</td>
                <td style={cell()}>{money(p.price)}</td>
                <td style={cell()}>{price(p.stopLoss)}</td>
                <td style={cell()}>{price(p.targetPrice)}</td>
                <td style={cell()}>
                  <button type="button" style={button} disabled={busy} onClick={() => decide(p, true)}>Approve</button>{' '}
                  <button type="button" style={button} disabled={busy} onClick={() => decide(p, false)}>Reject</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
