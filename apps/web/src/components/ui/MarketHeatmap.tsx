'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { colors } from '@atp/ui-tokens';

export interface HeatmapStock {
  symbol: string;
  lastPrice: number;
  changePercent: number;
  volume?: number;
  sector?: string;
  indices: Array<'NIFTY50' | 'BANKNIFTY' | 'SENSEX' | 'FNO'>;
}

type HeatmapFilter = 'ALL' | 'GAINERS' | 'LOSERS' | 'NIFTY50' | 'BANKNIFTY' | 'SENSEX' | 'FNO' | 'VOLUME';

function heatBackground(pct: number): string {
  if (pct >= 3) return '#065f46';
  if (pct >= 1.5) return '#047857';
  if (pct >= 0.5) return '#059669';
  if (pct > 0) return '#16a34a';
  if (pct === 0) return '#334155';
  if (pct > -0.5) return '#dc2626';
  if (pct > -1.5) return '#b91c1c';
  if (pct > -3) return '#991b1b';
  return '#7f1d1d';
}

export function MarketHeatmap({ stocks }: { stocks: HeatmapStock[] }) {
  const [filter, setFilter] = useState<HeatmapFilter>('ALL');
  const [search, setSearch] = useState('');

  const counts = useMemo(() => {
    return {
      ALL: stocks.length,
      GAINERS: stocks.filter((s) => s.changePercent > 0).length,
      LOSERS: stocks.filter((s) => s.changePercent < 0).length,
      NIFTY50: stocks.filter((s) => s.indices.includes('NIFTY50')).length,
      BANKNIFTY: stocks.filter((s) => s.indices.includes('BANKNIFTY')).length,
      SENSEX: stocks.filter((s) => s.indices.includes('SENSEX')).length,
      FNO: stocks.filter((s) => s.indices.includes('FNO')).length,
      VOLUME: stocks.filter((s) => (s.volume ?? 0) > 0).length,
    };
  }, [stocks]);

  const visible = useMemo(() => {
    const q = search.trim().toUpperCase();
    const filtered = stocks.filter((s) => {
      if (q && !s.symbol.includes(q)) return false;
      if (filter === 'GAINERS') return s.changePercent > 0;
      if (filter === 'LOSERS') return s.changePercent < 0;
      if (filter === 'NIFTY50' || filter === 'BANKNIFTY' || filter === 'SENSEX' || filter === 'FNO') {
        return s.indices.includes(filter);
      }
      return true;
    });

    if (filter === 'VOLUME') {
      return [...filtered].sort((a, b) => (b.volume ?? 0) - (a.volume ?? 0));
    }
    return [...filtered].sort((a, b) => b.changePercent - a.changePercent);
  }, [stocks, filter, search]);

  const pills: Array<{ id: HeatmapFilter; label: string; count: number }> = [
    { id: 'ALL', label: 'All', count: counts.ALL },
    { id: 'GAINERS', label: 'Top Gainers', count: counts.GAINERS },
    { id: 'LOSERS', label: 'Top Losers', count: counts.LOSERS },
    { id: 'NIFTY50', label: 'NIFTY 50', count: counts.NIFTY50 },
    { id: 'BANKNIFTY', label: 'BANK NIFTY', count: counts.BANKNIFTY },
    { id: 'SENSEX', label: 'SENSEX', count: counts.SENSEX },
    { id: 'FNO', label: 'F&O All', count: counts.FNO },
    { id: 'VOLUME', label: 'Turnover / Vol', count: counts.VOLUME },
  ];

  return (
    <div style={{ display: 'grid', gap: 14 }}>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {pills.map((pill) => {
            const active = filter === pill.id;
            return (
              <button
                key={pill.id}
                type="button"
                onClick={() => setFilter(pill.id)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '6px 11px',
                  borderRadius: 8,
                  border: `1px solid ${active ? colors.brandPrimary : colors.borderSubtle}`,
                  backgroundColor: active ? 'rgba(59, 130, 246, 0.18)' : colors.bgElevated,
                  color: active ? '#60a5fa' : colors.textPrimary,
                  fontSize: '0.8rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                <span>{pill.label}</span>
                <span
                  style={{
                    fontSize: '0.72rem',
                    padding: '1px 6px',
                    borderRadius: 999,
                    backgroundColor: active ? colors.brandPrimary : 'rgba(148, 163, 184, 0.16)',
                    color: active ? '#fff' : colors.textSecondary,
                  }}
                >
                  {pill.count}
                </span>
              </button>
            );
          })}
        </div>

        <input
          placeholder="Search symbol..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          style={{
            padding: '7px 11px',
            borderRadius: 8,
            border: `1px solid ${colors.borderSubtle}`,
            backgroundColor: colors.bgElevated,
            color: colors.textPrimary,
            fontSize: '0.82rem',
            minWidth: 160,
          }}
        />
      </div>

      <div
        className="tabular-nums"
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fill, minmax(96px, 1fr))',
          gridAutoRows: '64px',
          gridAutoFlow: 'dense',
          gap: 4,
          padding: 4,
          borderRadius: 10,
          backgroundColor: 'rgba(15, 23, 42, 0.7)',
          border: `1px solid ${colors.borderSubtle}`,
        }}
      >
        {visible.map((s) => {
          const abs = Math.abs(s.changePercent);
          const colSpan = abs >= 2.2 ? 2 : 1;
          const rowSpan = abs >= 1.1 ? 2 : 1;
          return (
            <Link
              key={s.symbol}
              href={`/chart/${encodeURIComponent(s.symbol)}`}
              title={`${s.symbol} • ₹${s.lastPrice.toLocaleString('en-IN')} (${s.changePercent >= 0 ? '+' : ''}${s.changePercent}%)`}
              style={{
                gridColumn: `span ${colSpan}`,
                gridRow: `span ${rowSpan}`,
                backgroundColor: heatBackground(s.changePercent),
                color: '#ffffff',
                textDecoration: 'none',
                borderRadius: 4,
                padding: '6px 8px',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                textAlign: 'center',
                overflow: 'hidden',
                transition: 'filter 0.12s ease',
              }}
            >
              <span
                style={{
                  fontWeight: 800,
                  fontSize: colSpan === 2 ? '0.92rem' : '0.75rem',
                  lineHeight: 1.15,
                  letterSpacing: '-0.01em',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  maxWidth: '100%',
                }}
              >
                {s.symbol}
              </span>
              <span
                style={{
                  fontWeight: 700,
                  fontSize: colSpan === 2 ? '0.88rem' : '0.72rem',
                  marginTop: 2,
                }}
              >
                {s.changePercent >= 0 ? '+' : ''}
                {s.changePercent.toFixed(2)}%
              </span>
              {rowSpan === 2 && (
                <span style={{ fontSize: '0.68rem', opacity: 0.85, marginTop: 2 }}>
                  ₹{s.lastPrice.toLocaleString('en-IN')}
                </span>
              )}
            </Link>
          );
        })}
      </div>
    </div>
  );
}
