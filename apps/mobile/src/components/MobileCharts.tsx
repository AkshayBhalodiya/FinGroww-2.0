import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { chartOther, chartPalette, colors, radii, spacing } from '@atp/ui-tokens';

const fmt = (n: number, d = 0) => n.toLocaleString('en-IN', { maximumFractionDigits: d });

export function foldSlices(items: Array<{ label: string; value: number }>, max: number = chartPalette.length) {
  const sorted = items.filter((i) => i.value > 0).sort((a, b) => b.value - a.value);
  const coloured = sorted.map((s, i) => ({ ...s, color: (chartPalette[i] ?? chartOther) as string }));
  if (coloured.length <= max) return coloured;
  const head = coloured.slice(0, max - 1);
  const rest = coloured.slice(max - 1).reduce((a, b) => a + b.value, 0);
  return [...head, { label: 'Other', value: rest, color: chartOther as string }];
}

export interface BarRow {
  label: string;
  value: number;
  sub?: string;
}

/** Horizontal bars; `diverging` grows from a centre zero line (mint up, coral down). */
export function BarList({
  rows,
  format = (v: number) => fmt(v, 2),
  diverging = false,
  color = colors.brandPrimary,
}: {
  rows: BarRow[];
  format?: (v: number) => string;
  diverging?: boolean;
  color?: string;
}) {
  if (rows.length === 0) return <Text style={s.muted}>No data</Text>;
  const max = Math.max(...rows.map((r) => Math.abs(r.value)), 1e-9);
  return (
    <View style={{ gap: spacing.md }}>
      {rows.map((r) => {
        const pct = Math.max((Math.abs(r.value) / max) * 100, 2);
        const up = r.value >= 0;
        const fill = diverging ? (up ? colors.bullish : colors.bearish) : color;
        return (
          <View key={r.label} style={s.barRow} accessibilityLabel={`${r.label} ${format(r.value)}`}>
            <View style={{ width: 78 }}>
              <Text style={s.barLabel} numberOfLines={1}>{r.label}</Text>
              {r.sub ? <Text style={s.barSub} numberOfLines={1}>{r.sub}</Text> : null}
            </View>
            <View style={s.track}>
              {diverging ? (
                <>
                  <View style={s.zero} />
                  <View
                    style={{
                      position: 'absolute',
                      top: 0,
                      bottom: 0,
                      width: `${pct / 2}%`,
                      [up ? 'left' : 'right']: '50%',
                      backgroundColor: fill,
                      borderTopRightRadius: up ? 5 : 0,
                      borderBottomRightRadius: up ? 5 : 0,
                      borderTopLeftRadius: up ? 0 : 5,
                      borderBottomLeftRadius: up ? 0 : 5,
                    }}
                  />
                </>
              ) : (
                <View style={{ width: `${pct}%`, height: '100%', backgroundColor: fill, borderTopRightRadius: 5, borderBottomRightRadius: 5 }} />
              )}
            </View>
            <Text style={[s.barValue, diverging && { color: fill }]}>{format(r.value)}</Text>
          </View>
        );
      })}
    </View>
  );
}

/** A single bar split into coloured segments with a legend underneath. */
export function SplitBar({
  parts,
}: {
  parts: Array<{ label: string; value: number; color: string }>;
}) {
  const total = parts.reduce((a, b) => a + b.value, 0);
  if (total <= 0) return <Text style={s.muted}>No data</Text>;
  return (
    <View style={{ gap: spacing.sm }}>
      <View style={s.splitTrack}>
        {parts.filter((p) => p.value > 0).map((p) => (
          <View key={p.label} style={{ flex: p.value, backgroundColor: p.color }} />
        ))}
      </View>
      <View style={s.legendRow}>
        {parts.map((p) => (
          <View key={p.label} style={s.legendItem}>
            <View style={[s.swatch, { backgroundColor: p.color }]} />
            <Text style={s.legendText}>{p.label} <Text style={{ color: colors.textPrimary, fontWeight: '800' }}>{p.value}</Text></Text>
          </View>
        ))}
      </View>
    </View>
  );
}

/** Allocation: stacked bar + legend with percentages (colour is never the only cue). */
export function Allocation({
  slices,
}: {
  slices: Array<{ label: string; value: number }>;
}) {
  const data = foldSlices(slices);
  const total = data.reduce((a, b) => a + b.value, 0);
  if (total <= 0) return <Text style={s.muted}>No data</Text>;
  return (
    <View style={{ gap: spacing.md }}>
      <View style={[s.splitTrack, { height: 18 }]}>
        {data.map((d) => (
          <View key={d.label} style={{ flex: d.value, backgroundColor: d.color }} />
        ))}
      </View>
      {data.map((d) => (
        <View key={d.label} style={s.allocRow}>
          <View style={[s.swatch, { backgroundColor: d.color }]} />
          <Text style={s.allocLabel} numberOfLines={1}>{d.label}</Text>
          <Text style={s.allocValue}>{((d.value / total) * 100).toFixed(1)}%</Text>
        </View>
      ))}
    </View>
  );
}

/** Simple labelled progress meter. */
export function Meter({
  value,
  max = 100,
  label,
  display,
  color = colors.brandPrimary,
}: {
  value: number;
  max?: number;
  label: string;
  display?: string;
  color?: string;
}) {
  const pct = Math.min(Math.max(value / max, 0), 1) * 100;
  return (
    <View style={{ gap: 6 }}>
      <View style={s.rowBetween}>
        <Text style={s.legendText}>{label}</Text>
        <Text style={[s.barValue, { width: undefined }]}>{display ?? `${Math.round(pct)}%`}</Text>
      </View>
      <View style={[s.track, { height: 10, borderRadius: 5 }]}>
        <View style={{ width: `${pct}%`, height: '100%', backgroundColor: color, borderRadius: 5 }} />
      </View>
    </View>
  );
}

export interface OiPoint {
  strike: number;
  ceOi: number;
  peOi: number;
}

/** Call vs put open interest per strike as paired bars; tap a strike for exact numbers. */
export function OiBars({ rows, spot, maxPain }: { rows: OiPoint[]; spot: number; maxPain?: number }) {
  const [sel, setSel] = useState<OiPoint | null>(null);
  if (rows.length === 0) return <Text style={s.muted}>No data</Text>;
  const max = Math.max(...rows.flatMap((r) => [r.ceOi, r.peOi]), 1);
  const H = 120;
  const call = chartPalette[1];
  const put = chartPalette[0];
  const nearest = rows.reduce((a, b) => (Math.abs(b.strike - spot) < Math.abs(a.strike - spot) ? b : a));
  return (
    <View style={{ gap: spacing.sm }}>
      <View style={s.legendRow}>
        <View style={s.legendItem}><View style={[s.swatch, { backgroundColor: call }]} /><Text style={s.legendText}>Call OI</Text></View>
        <View style={s.legendItem}><View style={[s.swatch, { backgroundColor: put }]} /><Text style={s.legendText}>Put OI</Text></View>
      </View>
      <Text style={s.readout}>
        {sel ? `${sel.strike}: Call ${fmt(sel.ceOi)} · Put ${fmt(sel.peOi)}` : 'Tap a strike for exact OI'}
      </Text>
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', height: H + 20, gap: 2 }}>
        {rows.map((r) => {
          const isSpot = r.strike === nearest.strike;
          const isPain = r.strike === maxPain;
          return (
            <Pressable key={r.strike} onPress={() => setSel(r)} style={{ flex: 1, alignItems: 'center', justifyContent: 'flex-end' }}>
              <View style={{ flexDirection: 'row', alignItems: 'flex-end', height: H, gap: 1 }}>
                <View style={{ width: 5, height: Math.max((r.ceOi / max) * H, 2), backgroundColor: call, borderTopLeftRadius: 2, borderTopRightRadius: 2 }} />
                <View style={{ width: 5, height: Math.max((r.peOi / max) * H, 2), backgroundColor: put, borderTopLeftRadius: 2, borderTopRightRadius: 2 }} />
              </View>
              <View style={[s.tick, isSpot && { backgroundColor: colors.textPrimary }, isPain && !isSpot && { backgroundColor: colors.warning }]} />
            </Pressable>
          );
        })}
      </View>
      <View style={s.legendRow}>
        <View style={s.legendItem}><View style={[s.swatch, { backgroundColor: colors.textPrimary }]} /><Text style={s.legendText}>Spot ≈ {nearest.strike}</Text></View>
        {maxPain !== undefined && (
          <View style={s.legendItem}><View style={[s.swatch, { backgroundColor: colors.warning }]} /><Text style={s.legendText}>Max pain {maxPain}</Text></View>
        )}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  muted: { color: colors.textMuted, fontSize: 12 },
  barRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  barLabel: { color: colors.textPrimary, fontSize: 12, fontWeight: '800' },
  barSub: { color: colors.textMuted, fontSize: 11, fontVariant: ['tabular-nums'] },
  track: { flex: 1, height: 12, backgroundColor: colors.bgElevated, borderRadius: radii.full, overflow: 'hidden' },
  zero: { position: 'absolute', left: '50%', top: 0, bottom: 0, width: 1, backgroundColor: colors.borderSubtle },
  barValue: { width: 66, textAlign: 'right', color: colors.textPrimary, fontSize: 12, fontWeight: '800', fontVariant: ['tabular-nums'] },
  splitTrack: { flexDirection: 'row', height: 14, borderRadius: 7, overflow: 'hidden', gap: 2 },
  legendRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  swatch: { width: 9, height: 9, borderRadius: 3 },
  legendText: { color: colors.textSecondary, fontSize: 12, fontWeight: '600' },
  allocRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  allocLabel: { flex: 1, color: colors.textPrimary, fontSize: 13, fontWeight: '600' },
  allocValue: { color: colors.textSecondary, fontSize: 13, fontWeight: '700', fontVariant: ['tabular-nums'] },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between' },
  readout: { color: colors.textSecondary, fontSize: 12, fontVariant: ['tabular-nums'], minHeight: 16 },
  tick: { width: '70%', height: 3, borderRadius: 2, marginTop: 4, backgroundColor: colors.borderSubtle },
});

/** Price ladder for a setup: stop → entry zone → targets, risk in coral and reward in mint. */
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
  const span = Math.max(Math.max(...all) - lo, 1e-9);
  const pos = (v: number) => ((v - lo) / span) * 100;
  const mid = (entryMin + entryMax) / 2;
  const far = targets.length ? (direction === 'BUY' ? Math.max(...targets) : Math.min(...targets)) : mid;
  const seg = (a: number, b: number, color: string) => (
    <View style={{ position: 'absolute', left: `${Math.min(pos(a), pos(b))}%`, width: `${Math.abs(pos(b) - pos(a))}%`, top: 8, height: 10, backgroundColor: color, opacity: 0.6, borderRadius: 4 }} />
  );
  return (
    <View style={{ gap: spacing.sm }}>
      <View style={{ height: 26 }}>
        {seg(stop, mid, colors.bearish)}
        {seg(mid, far, colors.bullish)}
        <View style={{ position: 'absolute', left: `${pos(entryMin)}%`, width: `${Math.max(pos(entryMax) - pos(entryMin), 2)}%`, top: 4, height: 18, backgroundColor: colors.textPrimary, borderRadius: 4 }} />
      </View>
      <View style={s.legendRow}>
        <View style={s.legendItem}><View style={[s.swatch, { backgroundColor: colors.bearish }]} /><Text style={s.legendText}>Stop {stop}</Text></View>
        <View style={s.legendItem}><View style={[s.swatch, { backgroundColor: colors.textPrimary }]} /><Text style={s.legendText}>Entry {entryMin}–{entryMax}</Text></View>
        {targets.map((t, i) => (
          <View key={i} style={s.legendItem}><View style={[s.swatch, { backgroundColor: colors.bullish }]} /><Text style={s.legendText}>T{i + 1} {t}</Text></View>
        ))}
      </View>
    </View>
  );
}
