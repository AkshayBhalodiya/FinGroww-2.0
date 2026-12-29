'use client';

import React from 'react';
import { PaperDay, paperSymbolLabel } from '@atp/types';
import { Card } from '../ui/Primitives';

const money = (n: number) => `₹${Math.abs(n).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

export function TodayCard({ today }: { today: PaperDay }) {
  const names = (symbols: string[]) => symbols.map(paperSymbolLabel).join(', ');
  const color = today.realised > 0 ? 'var(--bullish)' : today.realised < 0 ? 'var(--bearish)' : 'var(--text-primary)';

  return (
    <Card title="Today" subtitle="What was bought and sold today">
      {today.bought.length === 0 && today.sold.length === 0 ? (
        <div style={{ fontSize: '0.875rem', color: 'var(--text-secondary)' }}>Nothing bought or sold today.</div>
      ) : (
        <div className="tabular-nums" style={{ display: 'grid', gap: 8, fontSize: '0.875rem' }}>
          <div style={{ fontSize: '1.5rem', fontWeight: 500, color }}>
            {today.sold.length === 0 ? 'No trade finished yet' : `${today.realised < 0 ? '-' : '+'}${money(today.realised)}`}
          </div>
          {today.sold.length > 0 && <div style={{ color: 'var(--text-secondary)' }}>Result of {today.sold.length} finished trade(s), after charges</div>}
          {today.bought.length > 0 && <div>Bought: {names(today.bought.map((o) => o.symbol))}</div>}
          {today.sold.length > 0 && <div>Sold: {names(today.sold.map((t) => t.symbol))}</div>}
        </div>
      )}
    </Card>
  );
}
