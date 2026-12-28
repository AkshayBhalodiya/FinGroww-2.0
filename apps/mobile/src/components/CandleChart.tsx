import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { MarketCandleDto, ema, rsi, supertrend, vwap } from '@atp/types';
import { colors, radii, spacing } from '@atp/ui-tokens';

export interface SetupLevels {
  entryMin: number;
  entryMax: number;
  stopLoss: number;
  targets: number[];
}

const INDICATORS = ['EMA 20', 'EMA 50', 'VWAP', 'Supertrend', 'RSI'] as const;
type Indicator = (typeof INDICATORS)[number];
const RSI_HEIGHT = 56;
const HEIGHT = 260;
const VOLUME = 48;
const fmt = (n: number) => n.toLocaleString('en-IN', { maximumFractionDigits: 2 });

/** Candles drawn with plain views (no SVG dependency). Shows as many recent bars as fit; tap one for OHLCV. */
export function CandleChart({ candles, levels }: { candles: MarketCandleDto[]; levels?: SetupLevels | null }) {
  const [width, setWidth] = useState(0);
  const [picked, setPicked] = useState<MarketCandleDto | null>(null);
  const [active, setActive] = useState<Indicator[]>([]);
  // VWAP restarts every session, so it only means something on intraday bars.
  const intraday = candles.length > 1 && Date.parse(candles[1].openTime) - Date.parse(candles[0].openTime) < 20 * 60 * 60_000;
  const shown = width ? candles.slice(-Math.floor(width / 6)) : [];
  const lines = levels
    ? [
        { value: levels.stopLoss, color: colors.bearish, label: 'SL' },
        { value: levels.entryMin, color: colors.info, label: 'Entry' },
        { value: levels.entryMax, color: colors.info, label: 'Entry' },
        ...levels.targets.map((t, i) => ({ value: t, color: colors.bullish, label: `T${i + 1}` })),
      ]
    : [];
  // Computed over every candle, then cut to the bars on screen, so the left edge is already warmed up.
  const closes = candles.map((c) => c.close);
  const trend = active.includes('Supertrend') ? supertrend(candles) : [];
  const overlays: Array<{ name: string; color: string | ((i: number) => string); values: Array<number | null> }> = [
    ...(active.includes('EMA 20') ? [{ name: 'EMA 20', color: '#f5b942', values: ema(closes, 20) }] : []),
    ...(active.includes('EMA 50') ? [{ name: 'EMA 50', color: '#a78bfa', values: ema(closes, 50) }] : []),
    ...(active.includes('VWAP') && intraday ? [{ name: 'VWAP', color: '#38bdf8', values: vwap(candles) }] : []),
    ...(trend.length ? [{ name: 'Supertrend', color: (i: number) => (trend[i]?.up ? colors.bullish : colors.bearish), values: trend.map((p) => p?.value ?? null) }] : []),
  ];
  const strength = active.includes('RSI') ? rsi(closes) : [];
  const offset = candles.length - shown.length;
  const bar = picked && shown.includes(picked) ? picked : shown[shown.length - 1];
  const barIndex = bar ? candles.indexOf(bar) : -1;
  const values = [
    ...shown.flatMap((c) => [c.high, c.low]),
    ...lines.map((l) => l.value),
    ...overlays.flatMap((o) => o.values.slice(offset).filter((v): v is number => v !== null)),
  ];
  const max = values.length ? Math.max(...values) : 1;
  const min = values.length ? Math.min(...values) : 0;
  const span = max - min || 1;
  const y = (v: number) => ((max - v) / span) * HEIGHT;
  const maxVolume = Math.max(1, ...shown.map((c) => c.volume));

  if (candles.length === 0) return <Text style={s.muted}>No candles for this range.</Text>;

  return (
    <View style={{ gap: spacing.sm }}>
      <View style={s.chips}>
        {INDICATORS.filter((name) => name !== 'VWAP' || intraday).map((name) => {
          const on = active.includes(name);
          return (
            <Pressable
              key={name}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              onPress={() => setActive((all) => (on ? all.filter((x) => x !== name) : [...all, name]))}
              style={[s.chip, on && s.chipOn]}
            >
              <Text style={[s.chipText, on && s.chipTextOn]}>{name}</Text>
            </Pressable>
          );
        })}
      </View>
      {barIndex >= 0 && (overlays.length > 0 || strength.length > 0) && (
        <Text style={s.muted}>
          {[
            ...overlays.map((o) => `${o.name} ${o.values[barIndex] === null ? '—' : fmt(o.values[barIndex] as number)}`),
            ...(strength.length ? [`RSI ${strength[barIndex] === null ? '—' : fmt(strength[barIndex] as number)}`] : []),
          ].join(' · ')}
        </Text>
      )}
      {bar && (
        <Text style={s.muted}>
          {new Date(bar.openTime).toLocaleString('en-IN')} · O {fmt(bar.open)} H {fmt(bar.high)} L {fmt(bar.low)} C {fmt(bar.close)} · Vol {fmt(bar.volume)}
        </Text>
      )}
      <View style={s.plot} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
        <View style={{ height: HEIGHT }}>
          <View style={s.row}>
            {shown.map((c, index) => {
              const color = c.close >= c.open ? colors.bullish : colors.bearish;
              return (
                <Pressable key={c.openTime} onPress={() => setPicked(c)} style={[s.slot, c === bar && s.slotActive]}>
                  <View style={{ position: 'absolute', top: y(c.high), height: Math.max(y(c.low) - y(c.high), 1), width: 1, backgroundColor: color }} />
                  <View style={{ position: 'absolute', top: y(Math.max(c.open, c.close)), height: Math.max(Math.abs(y(c.open) - y(c.close)), 1), width: 4, backgroundColor: color }} />
                  {overlays.map((o) => {
                    const value = o.values[offset + index];
                    return value === null ? null : (
                      <View key={o.name} style={[s.point, { top: y(value) - 1.5, backgroundColor: typeof o.color === 'string' ? o.color : o.color(offset + index) }]} />
                    );
                  })}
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
        {strength.length > 0 && (
          <View style={{ height: RSI_HEIGHT }}>
            {[30, 70].map((level) => (
              <View key={level} pointerEvents="none" style={[s.level, { top: ((100 - level) / 100) * RSI_HEIGHT, borderColor: colors.borderSubtle }]} />
            ))}
            <View style={s.row}>
              {shown.map((c, index) => {
                const value = strength[offset + index];
                return (
                  <View key={c.openTime} style={s.slot}>
                    {value === null ? null : <View style={[s.point, { top: ((100 - value) / 100) * RSI_HEIGHT - 1.5, backgroundColor: '#e879f9' }]} />}
                  </View>
                );
              })}
            </View>
          </View>
        )}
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
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: { minHeight: 30, justifyContent: 'center', paddingHorizontal: 10, borderRadius: radii.full, borderWidth: 1, borderColor: colors.borderSubtle },
  chipOn: { borderColor: colors.brandPrimary, backgroundColor: colors.bgElevated },
  chipText: { color: colors.textSecondary, fontSize: 12, fontWeight: '700' },
  chipTextOn: { color: colors.textPrimary },
  point: { position: 'absolute', width: 3, height: 3, borderRadius: 2 },
  plot: { backgroundColor: colors.bgElevated, borderRadius: radii.md, overflow: 'hidden', gap: spacing.sm },
  row: { flexDirection: 'row', height: '100%', justifyContent: 'flex-end' },
  slot: { width: 6, height: '100%', alignItems: 'center' },
  slotActive: { backgroundColor: 'rgba(255,255,255,0.08)' },
  level: { position: 'absolute', left: 0, right: 0, borderTopWidth: 1, borderStyle: 'dashed' },
  levelText: { position: 'absolute', left: 4, top: -14, fontSize: 10, fontWeight: '700' },
  muted: { color: colors.textSecondary, fontSize: 12, fontVariant: ['tabular-nums'] },
});
