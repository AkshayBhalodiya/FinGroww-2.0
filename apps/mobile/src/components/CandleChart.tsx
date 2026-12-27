import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { MarketCandleDto } from '@atp/types';
import { colors, radii, spacing } from '@atp/ui-tokens';

export interface SetupLevels {
  entryMin: number;
  entryMax: number;
  stopLoss: number;
  targets: number[];
}

const HEIGHT = 260;
const VOLUME = 48;
const fmt = (n: number) => n.toLocaleString('en-IN', { maximumFractionDigits: 2 });

/** Candles drawn with plain views (no SVG dependency). Shows as many recent bars as fit; tap one for OHLCV. */
export function CandleChart({ candles, levels }: { candles: MarketCandleDto[]; levels?: SetupLevels | null }) {
  const [width, setWidth] = useState(0);
  const [picked, setPicked] = useState<MarketCandleDto | null>(null);
  const shown = width ? candles.slice(-Math.floor(width / 6)) : [];
  const lines = levels
    ? [
        { value: levels.stopLoss, color: colors.bearish, label: 'SL' },
        { value: levels.entryMin, color: colors.info, label: 'Entry' },
        { value: levels.entryMax, color: colors.info, label: 'Entry' },
        ...levels.targets.map((t, i) => ({ value: t, color: colors.bullish, label: `T${i + 1}` })),
      ]
    : [];
  const values = [...shown.flatMap((c) => [c.high, c.low]), ...lines.map((l) => l.value)];
  const max = values.length ? Math.max(...values) : 1;
  const min = values.length ? Math.min(...values) : 0;
  const span = max - min || 1;
  const y = (v: number) => ((max - v) / span) * HEIGHT;
  const maxVolume = Math.max(1, ...shown.map((c) => c.volume));
  const bar = picked && shown.includes(picked) ? picked : shown[shown.length - 1];

  if (candles.length === 0) return <Text style={s.muted}>No candles for this range.</Text>;

  return (
    <View style={{ gap: spacing.sm }}>
      {bar && (
        <Text style={s.muted}>
          {new Date(bar.openTime).toLocaleString('en-IN')} · O {fmt(bar.open)} H {fmt(bar.high)} L {fmt(bar.low)} C {fmt(bar.close)} · Vol {fmt(bar.volume)}
        </Text>
      )}
      <View style={s.plot} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
        <View style={{ height: HEIGHT }}>
          <View style={s.row}>
            {shown.map((c) => {
              const color = c.close >= c.open ? colors.bullish : colors.bearish;
              return (
                <Pressable key={c.openTime} onPress={() => setPicked(c)} style={[s.slot, c === bar && s.slotActive]}>
                  <View style={{ position: 'absolute', top: y(c.high), height: Math.max(y(c.low) - y(c.high), 1), width: 1, backgroundColor: color }} />
                  <View style={{ position: 'absolute', top: y(Math.max(c.open, c.close)), height: Math.max(Math.abs(y(c.open) - y(c.close)), 1), width: 4, backgroundColor: color }} />
                </Pressable>
              );
            })}
          </View>
          {lines.map((l, i) => (
            <View key={`${l.label}-${i}`} pointerEvents="none" style={[s.level, { top: y(l.value), borderColor: l.color }]}>
              <Text style={[s.levelText, { color: l.color }]}>{l.label} {fmt(l.value)}</Text>
            </View>
          ))}
        </View>
        <View style={[s.row, { height: VOLUME, alignItems: 'flex-end' }]}>
          {shown.map((c) => (
            <View key={c.openTime} style={[s.slot, { justifyContent: 'flex-end' }]}>
              <View style={{ width: 4, height: (c.volume / maxVolume) * VOLUME, backgroundColor: c.close >= c.open ? colors.bullish : colors.bearish, opacity: 0.45 }} />
            </View>
          ))}
        </View>
      </View>
      <Text style={s.muted}>High {fmt(max)} · Low {fmt(min)} · {shown.length} bars</Text>
    </View>
  );
}

const s = StyleSheet.create({
  plot: { backgroundColor: colors.bgElevated, borderRadius: radii.md, overflow: 'hidden', gap: spacing.sm },
  row: { flexDirection: 'row', height: '100%', justifyContent: 'flex-end' },
  slot: { width: 6, height: '100%', alignItems: 'center' },
  slotActive: { backgroundColor: 'rgba(255,255,255,0.08)' },
  level: { position: 'absolute', left: 0, right: 0, borderTopWidth: 1, borderStyle: 'dashed' },
  levelText: { position: 'absolute', left: 4, top: -14, fontSize: 10, fontWeight: '700' },
  muted: { color: colors.textSecondary, fontSize: 12, fontVariant: ['tabular-nums'] },
});
