'use client';

import { useEffect, useState } from 'react';
import type { OrderEstimateDto } from '@atp/types';
import { apiClient } from '../lib/api';

const rupees = (n: number) => `₹${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Estimated charges and cash of the order on the ticket, worked out by the server. */
export function OrderCost({ symbol, quantity, price, product }: { symbol: string; quantity: number; price: number; product: 'NRML' | 'MIS' }) {
  const [estimate, setEstimate] = useState<OrderEstimateDto | null>(null);

  useEffect(() => {
    let alive = true;
    if (!(quantity >= 1) || !(price > 0)) {
      setEstimate(null);
      return;
    }
    // Waits for typing to pause; the last figures stay meanwhile, so the ticket does not jump.
    const timer = setTimeout(() => {
      apiClient
        .estimatePaperOrder({ symbol, quantity, price, product })
        .then((r) => alive && setEstimate(r.data))
        .catch(() => alive && setEstimate(null));
    }, 300);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [symbol, quantity, price, product]);

  if (!estimate) return null;
  const rows: Array<[string, string]> = [
    [estimate.margin ? 'Margin and charges to buy' : 'Cash to buy', rupees(estimate.buy.cash)],
    ['Charges (buy / sell)', `${rupees(estimate.buy.charges)} / ${rupees(estimate.sell.charges)}`],
  ];
  return (
    <div style={{ display: 'grid', gap: 4 }}>
      {rows.map(([label, value]) => (
        <div key={label} style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
          <span style={{ color: 'var(--text-secondary)' }}>{label}</span>
          <span style={{ textAlign: 'right' }}>{value}</span>
        </div>
      ))}
    </div>
  );
}
