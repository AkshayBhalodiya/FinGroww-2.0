'use client';

import React, { useState } from 'react';
import { chartOther, chartPalette, colors } from '@atp/ui-tokens';

const fmt = (n: number, digits = 0) => n.toLocaleString('en-IN', { maximumFractionDigits: digits });

/** Folds slices beyond the palette into a single "Other" slice. */
export function foldSlices<T extends { label: string; value: number }>(items: T[], max = chartPalette.length) {
  const sorted = [...items].filter((i) => i.value > 0).sort((a, b) => b.value - a.value);
  if (sorted.length <= max) return sorted.map((s, i) => ({ ...s, color: chartPalette[i] as string }));
  const head = sorted.slice(0, max - 1).map((s, i) => ({ ...s, color: chartPalette[i] as string }));
  const rest = sorted.slice(max - 1).reduce((a, b) => a + b.value, 0);
  return [...head, { label: 'Other', value: rest, color: chartOther } as (typeof head)[number]];
}

/* ------------------------------------------------------------------ BarList */

export interface BarRow {
  label: string;
  value: number;
  /** Secondary text shown under the label, e.g. a price. */
  sub?: string;
}

/**
 * Horizontal bars. With `diverging`, bars grow left (negative, coral) or right (positive, mint)
 * from a shared zero line; otherwise a single brand-coloured magnitude bar.
 */
export function BarList({
  rows,
  format = (v: number) => fmt(v, 2),
  diverging = false,
  color = colors.brandPrimary,
  empty = 'No data',
}: {
  rows: BarRow[];
  format?: (v: number) => string;
  diverging?: boolean;
  color?: string;
  empty?: string;
}) {
  if (rows.length === 0) return <div style={{ color: colors.textMuted, fontSize: '0.84rem' }}>{empty}</div>;
  const max = Math.max(...rows.map((r) => Math.abs(r.value)), 1e-9);
  return (
    <div role="table" style={{ display: 'grid', gap: 10 }}>
      {rows.map((r) => {
        const w = Math.max((Math.abs(r.value) / max) * 100, 1.5);
        const up = r.value >= 0;
        const fill = diverging ? (up ? colors.bullish : colors.bearish) : color;
        return (
          <div key={r.label} role="row" title={`${r.label}: ${format(r.value)}`} style={{ display: 'grid', gridTemplateColumns: '92px 1fr 84px', alignItems: 'center', gap: 10, fontSize: '0.82rem' }}>
            <div style={{ overflow: 'hidden' }}>
              <div style={{ fontWeight: 700, color: colors.textPrimary, whiteSpace: 'nowrap', textOverflow: 'ellipsis', overflow: 'hidden' }}>{r.label}</div>
              {r.sub && <div style={{ color: colors.textMuted, fontSize: '0.72rem' }}>{r.sub}</div>}
            </div>
            <div style={{ position: 'relative', height: 12 }} aria-hidden>
              {diverging ? (
                <>
                  <div style={{ position: 'absolute', left: '50%', top: -3, bottom: -3, width: 1, background: colors.borderSubtle }} />
                  <div style={{ position: 'absolute', top: 0, height: 12, width: `${w / 2}%`, [up ? 'left' : 'right']: '50%', background: fill, borderRadius: up ? '0 6px 6px 0' : '6px 0 0 6px' }} />
                </>
              ) : (
                <div style={{ width: `${w}%`, height: 12, background: fill, borderRadius: '0 6px 6px 0', minWidth: 3 }} />
              )}
            </div>
            <div className="tabular-nums" style={{ textAlign: 'right', fontWeight: 700, color: diverging ? fill : colors.textPrimary }}>{format(r.value)}</div>
          </div>
        );
      })}
    </div>
  );
}

/* -------------------------------------------------------------------- Donut */

export function Donut({
  slices,
  centerLabel,
  centerValue,
  format = (v: number) => fmt(v),
}: {
  slices: Array<{ label: string; value: number }>;
  centerLabel?: string;
  centerValue?: string;
  format?: (v: number) => string;
}) {
  const [hover, setHover] = useState<string | null>(null);
  const data = foldSlices(slices);
  const total = data.reduce((a, b) => a + b.value, 0);
  if (total <= 0) return <div style={{ color: colors.textMuted, fontSize: '0.84rem' }}>No data</div>;
  const r = 52;
  const c = 2 * Math.PI * r;
  let acc = 0;
  const active = data.find((d) => d.label === hover);
  return (
    <div style={{ display: 'flex', gap: 24, alignItems: 'center', flexWrap: 'wrap' }}>
      <svg viewBox="0 0 140 140" width={170} height={170} role="img" aria-label="Allocation chart">
        <g transform="rotate(-90 70 70)">
          {data.map((d) => {
            const len = (d.value / total) * c;
            const gap = data.length > 1 ? 2 : 0;
            const el = (
              <circle
                key={d.label}
                cx={70}
                cy={70}
                r={r}
                fill="none"
                stroke={d.color}
                strokeWidth={hover === d.label ? 22 : 18}
                strokeDasharray={`${Math.max(len - gap, 0.5)} ${c}`}
                strokeDashoffset={-acc}
                onMouseEnter={() => setHover(d.label)}
                onMouseLeave={() => setHover(null)}
                style={{ transition: 'stroke-width 0.15s', cursor: 'pointer' }}
              >
                <title>{`${d.label}: ${format(d.value)} (${((d.value / total) * 100).toFixed(1)}%)`}</title>
              </circle>
            );
            acc += len;
            return el;
          })}
        </g>
        <text x={70} y={66} textAnchor="middle" fill={colors.textMuted} fontSize={9} fontWeight={700}>
          {active ? active.label : centerLabel ?? 'Total'}
        </text>
        <text x={70} y={82} textAnchor="middle" fill={colors.textPrimary} fontSize={14} fontWeight={800}>
          {active ? `${((active.value / total) * 100).toFixed(1)}%` : centerValue ?? format(total)}
        </text>
      </svg>
      <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 8, flex: 1, minWidth: 180 }}>
        {data.map((d) => (
          <li key={d.label} onMouseEnter={() => setHover(d.label)} onMouseLeave={() => setHover(null)} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.84rem', opacity: hover && hover !== d.label ? 0.5 : 1 }}>
            <span style={{ width: 10, height: 10, borderRadius: 3, background: d.color, flex: '0 0 auto' }} />
            <span style={{ flex: 1, color: colors.textPrimary }}>{d.label}</span>
            <span className="tabular-nums" style={{ color: colors.textSecondary }}>{((d.value / total) * 100).toFixed(1)}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* -------------------------------------------------------------- StackedBar */

/** One horizontal bar split into labelled segments (e.g. positive / neutral / negative). */
export function SplitBar({
  parts,
  height = 14,
}: {
  parts: Array<{ label: string; value: number; color: string }>;
  height?: number;
}) {
  const total = parts.reduce((a, b) => a + b.value, 0);
  if (total <= 0) return <div style={{ color: colors.textMuted, fontSize: '0.84rem' }}>No data</div>;
  return (
    <div style={{ display: 'grid', gap: 8 }}>
      <div style={{ display: 'flex', gap: 2, height, borderRadius: 999, overflow: 'hidden' }} role="img" aria-label={parts.map((p) => `${p.label} ${p.value}`).join(', ')}>
        {parts.filter((p) => p.value > 0).map((p) => (
          <div key={p.label} title={`${p.label}: ${p.value}`} style={{ flex: p.value, background: p.color }} />
        ))}
      </div>
      <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', fontSize: '0.78rem', color: colors.textSecondary }}>
        {parts.map((p) => (
          <span key={p.label} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <span style={{ width: 8, height: 8, borderRadius: 2, background: p.color }} />
            {p.label} <strong className="tabular-nums" style={{ color: colors.textPrimary }}>{p.value}</strong>
          </span>
        ))}
      </div>
    </div>
  );
}

/* --------------------------------------------------------------------- Ring */

export function Ring({
  value,
  max = 100,
  label,
  color = colors.brandPrimary,
  size = 120,
  display,
}: {
  value: number;
  max?: number;
  label?: string;
  color?: string;
  size?: number;
  display?: string;
}) {
  const pct = Math.min(Math.max(value / max, 0), 1);
  const r = 48;
  const c = 2 * Math.PI * r;
  return (
    <svg viewBox="0 0 120 120" width={size} height={size} role="img" aria-label={`${label ?? 'Progress'}: ${display ?? Math.round(pct * 100) + '%'}`}>
      <circle cx={60} cy={60} r={r} fill="none" stroke={colors.bgElevated} strokeWidth={10} />
      <circle cx={60} cy={60} r={r} fill="none" stroke={color} strokeWidth={10} strokeLinecap="round" strokeDasharray={`${pct * c} ${c}`} transform="rotate(-90 60 60)" />
      <text x={60} y={label ? 58 : 66} textAnchor="middle" fill={colors.textPrimary} fontSize={22} fontWeight={800}>
        {display ?? `${Math.round(pct * 100)}%`}
      </text>
      {label && (
        <text x={60} y={76} textAnchor="middle" fill={colors.textMuted} fontSize={9} fontWeight={700}>
          {label}
        </text>
      )}
    </svg>
  );
}

/* ----------------------------------------------------------------- OI chart */

export interface OiPoint {
  strike: number;
  ceOi: number;
  peOi: number;
}

/** Call vs put open interest per strike, with spot and max-pain markers. */
export function OiChart({ rows, spot, maxPain }: { rows: OiPoint[]; spot: number; maxPain?: number }) {
  const [hover, setHover] = useState<OiPoint | null>(null);
  if (rows.length === 0) return <div style={{ color: colors.textMuted }}>No data</div>;
  const W = 720;
  const H = 240;
  const padL = 8;
  const padB = 28;
  const padT = 16;
  const max = Math.max(...rows.flatMap((r) => [r.ceOi, r.peOi]), 1);
  const slot = (W - padL * 2) / rows.length;
  const bw = Math.min(slot * 0.34, 20);
  const y = (v: number) => padT + (H - padT - padB) * (1 - v / max);
  const xs = rows.map((_, i) => padL + slot * i + slot / 2);
  const strikes = rows.map((r) => r.strike);
  const xOf = (price: number) => {
    if (price <= strikes[0]) return xs[0];
    if (price >= strikes[strikes.length - 1]) return xs[xs.length - 1];
    const i = strikes.findIndex((s, idx) => idx < strikes.length - 1 && price >= s && price <= strikes[idx + 1]);
    const t = (price - strikes[i]) / (strikes[i + 1] - strikes[i]);
    return xs[i] + (xs[i + 1] - xs[i]) * t;
  };
  const [cCall, cPut] = [chartPalette[1], chartPalette[0]]; // orange = calls, blue = puts
  return (
    <div>
      <div style={{ display: 'flex', gap: 16, fontSize: '0.78rem', color: colors.textSecondary, marginBottom: 6, flexWrap: 'wrap' }}>
        <span><span style={{ display: 'inline-block', width: 9, height: 9, borderRadius: 2, background: cCall, marginRight: 6 }} />Call OI</span>
        <span><span style={{ display: 'inline-block', width: 9, height: 9, borderRadius: 2, background: cPut, marginRight: 6 }} />Put OI</span>
        <span style={{ marginLeft: 'auto', minHeight: 18 }} className="tabular-nums">
          {hover ? `${hover.strike}: Call ${fmt(hover.ceOi)} · Put ${fmt(hover.peOi)}` : 'Hover a strike for exact OI'}
        </span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="Open interest by strike" style={{ display: 'block' }}>
        {[0.25, 0.5, 0.75, 1].map((t) => (
          <line key={t} x1={padL} x2={W - padL} y1={y(max * t)} y2={y(max * t)} stroke={colors.borderSubtle} strokeWidth={1} strokeDasharray="3 4" />
        ))}
        <line x1={padL} x2={W - padL} y1={H - padB} y2={H - padB} stroke={colors.borderSubtle} />
        {rows.map((r, i) => (
          <g key={r.strike} onMouseEnter={() => setHover(r)} onMouseLeave={() => setHover(null)}>
            <rect x={xs[i] - slot / 2} y={0} width={slot} height={H - padB} fill={hover?.strike === r.strike ? 'rgba(255,255,255,0.05)' : 'transparent'} />
            <rect x={xs[i] - bw - 1} y={y(r.ceOi)} width={bw} height={H - padB - y(r.ceOi)} fill={cCall} rx={3} />
            <rect x={xs[i] + 1} y={y(r.peOi)} width={bw} height={H - padB - y(r.peOi)} fill={cPut} rx={3} />
            <text x={xs[i]} y={H - 10} textAnchor="middle" fill={colors.textMuted} fontSize={10}>{r.strike}</text>
          </g>
        ))}
        <line x1={xOf(spot)} x2={xOf(spot)} y1={padT - 6} y2={H - padB} stroke={colors.textPrimary} strokeWidth={1.5} strokeDasharray="4 3" />
        <text x={xOf(spot)} y={padT - 8} textAnchor="middle" fill={colors.textPrimary} fontSize={10} fontWeight={700}>Spot {fmt(spot)}</text>
        {maxPain !== undefined && (
          <>
            <line x1={xOf(maxPain)} x2={xOf(maxPain)} y1={padT + 6} y2={H - padB} stroke={colors.warning} strokeWidth={1.5} />
            <text x={xOf(maxPain)} y={padT + 4} textAnchor="middle" fill={colors.warning} fontSize={10} fontWeight={700}>Max pain {fmt(maxPain)}</text>
          </>
        )}
      </svg>
    </div>
  );
}

/* ---------------------------------------------------------------- TradePlan */

/**
 * Price ladder for a trade setup: stop → entry zone → targets on one axis.
 * Risk side is coral, reward side mint; works for both BUY and SELL setups.
 */
export function TradePlan({
  direction,
  stop,
  entryMin,
  entryMax,
  targets,
}: {
  direction: 'BUY' | 'SELL';
  stop: number;
  entryMin: number;
  entryMax: number;
  targets: number[];
}) {
  const all = [stop, entryMin, entryMax, ...targets];
  const lo = Math.min(...all);
  const hi = Math.max(...all);
  const span = Math.max(hi - lo, 1e-9);
  const W = 640;
  const padX = 24;
  const x = (v: number) => padX + ((v - lo) / span) * (W - padX * 2);
  const entryMid = (entryMin + entryMax) / 2;
  const riskLeft = Math.min(x(stop), x(entryMid));
  const riskW = Math.abs(x(entryMid) - x(stop));
  const farTarget = targets.length ? (direction === 'BUY' ? Math.max(...targets) : Math.min(...targets)) : entryMid;
  const rewardLeft = Math.min(x(entryMid), x(farTarget));
  const rewardW = Math.abs(x(farTarget) - x(entryMid));
  const mark = (v: number, label: string, color: string, row: 0 | 1) => (
    <g key={label + v}>
      <line x1={x(v)} x2={x(v)} y1={36} y2={64} stroke={color} strokeWidth={2} />
      <text x={x(v)} y={row === 0 ? 28 : 82} textAnchor="middle" fill={color} fontSize={10} fontWeight={700}>
        {label} {v}
      </text>
    </g>
  );
  return (
    <svg viewBox={`0 0 ${W} 96`} width="100%" role="img" aria-label="Trade plan: stop, entry zone and targets" style={{ display: 'block', maxWidth: 680 }}>
      <rect x={riskLeft} y={44} width={riskW} height={12} rx={4} fill={colors.bearish} opacity={0.55} />
      <rect x={rewardLeft} y={44} width={rewardW} height={12} rx={4} fill={colors.bullish} opacity={0.55} />
      <rect x={x(entryMin)} y={40} width={Math.max(x(entryMax) - x(entryMin), 4)} height={20} rx={4} fill={colors.textPrimary} opacity={0.9}>
        <title>{`Entry zone ${entryMin} – ${entryMax}`}</title>
      </rect>
      {mark(stop, 'Stop', colors.bearish, 0)}
      {targets.map((t, i) => mark(t, `T${i + 1}`, colors.bullish, i % 2 === 0 ? 0 : 1))}
      <text x={x(entryMid)} y={82} textAnchor="middle" fill={colors.textPrimary} fontSize={10} fontWeight={700}>Entry {entryMin}–{entryMax}</text>
    </svg>
  );
}
