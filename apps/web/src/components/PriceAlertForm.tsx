'use client';

import React, { useState } from 'react';
import { AlertConditionType } from '@atp/types';
import { apiClient } from '../lib/api';

/** Sets an alert at a price typed beside the chart; above or below follows from the current price. */
export function PriceAlertForm({ symbol, price }: { symbol: string; price?: number }) {
  const [value, setValue] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (price === undefined) return null;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const target = Number(value);
    if (!(target >= 0.05) || price === undefined) return;
    const conditionType = target >= price ? AlertConditionType.PRICE_ABOVE : AlertConditionType.PRICE_BELOW;
    setBusy(true);
    setNote(null);
    try {
      await apiClient.createAlert({ symbol, conditionType, targetValue: target });
      setNote(`Alert set: ${symbol} ${target >= price ? 'above' : 'below'} ₹${target}`);
      setValue('');
    } catch (err) {
      setNote((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(e) => void submit(e)} style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 12 }}>
      <input
        aria-label="Alert price"
        type="number"
        min={0.05}
        step="0.05"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder="Alert me at ₹"
        style={{ width: 150, padding: '6px 10px', borderRadius: 6, border: '1px solid var(--border-subtle)', background: 'var(--bg-elevated)', color: 'var(--text-primary)' }}
      />
      <button type="submit" disabled={busy || !value} style={{ padding: '6px 12px', borderRadius: 6, border: '1px solid var(--border-strong)', background: 'transparent', color: 'var(--text-primary)', fontWeight: 600, cursor: 'pointer' }}>
        Set alert
      </button>
      {note && <span style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)' }}>{note}</span>}
    </form>
  );
}
