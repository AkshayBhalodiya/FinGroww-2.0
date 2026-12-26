'use client';

import React from 'react';
import { colors } from '@atp/ui-tokens';

export interface ChartPoint {
  label: string;
  value: number;
}

export function LiveAreaChart({
  points,
  color = colors.brandPrimary,
  height = 160,
  zeroLine = false,
}: {
  points: ChartPoint[];
  color?: string;
  height?: number;
  zeroLine?: boolean;
}) {
  if (points.length < 2) {
    return (
      <div
        style={{
          height,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: colors.textMuted,
          fontSize: '0.84rem',
        }}
      >
        Collecting live ticks...
      </div>
    );
  }

  const width = 640;
  const padX = 12;
  const padY = 14;
  const values = points.map((p) => p.value);
  const minVal = Math.min(...values, ...(zeroLine ? [0] : []));
  const maxVal = Math.max(...values, ...(zeroLine ? [0] : []));
  const range = Math.max(0.01, maxVal - minVal);

  const coords = points.map((p, i) => {
    const x = padX + (i / (points.length - 1)) * (width - padX * 2);
    const y = padY + (1 - (p.value - minVal) / range) * (height - padY * 2);
    return { x, y };
  });

  const linePath = coords
    .map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
    .join(' ');
  const areaPath = `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${height - padY} L ${coords[0].x.toFixed(1)} ${height - padY} Z`;

  const zeroY = padY + (1 - (0 - minVal) / range) * (height - padY * 2);
  const gradId = `grad-${color.replace(/[^a-zA-Z0-9]/g, '')}`;

  return (
    <svg viewBox={`0 0 ${width} ${height}`} style={{ width: '100%', height, display: 'block' }}>
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.32" />
          <stop offset="100%" stopColor={color} stopOpacity="0.02" />
        </linearGradient>
      </defs>

      {zeroLine && (
        <line
          x1={padX}
          y1={zeroY}
          x2={width - padX}
          y2={zeroY}
          stroke={colors.borderSubtle}
          strokeDasharray="4 4"
          strokeWidth="1"
        />
      )}

      <path d={areaPath} fill={`url(#${gradId})`} />
      <path d={linePath} fill="none" stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      <circle
        cx={coords[coords.length - 1].x}
        cy={coords[coords.length - 1].y}
        r="4"
        fill={color}
      />
    </svg>
  );
}
