import React from 'react';
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { ActivityIndicator, Button, Chip as PaperChip, Surface, Text } from 'react-native-paper';
import { Ionicons } from '@expo/vector-icons';
import { colors, radii, spacing, tints } from '@atp/ui-tokens';

export function MobileLoader({ label = 'Loading market data...' }: { label?: string }) {
  return (
    <Surface style={styles.loaderBox} elevation={1}>
      <ActivityIndicator animating size="large" color={colors.brandPrimary} />
      <Text variant="bodyMedium" style={styles.loaderText}>
        {label}
      </Text>
    </Surface>
  );
}

export function MobileEmptyState({ title, description }: { title: string; description: string }) {
  return (
    <Surface style={styles.emptyBox} elevation={0}>
      <View style={styles.emptyIconWrap}>
        <Ionicons name="albums-outline" size={24} color={colors.brandPrimaryHover} />
      </View>
      <Text variant="titleSmall" style={styles.emptyTitle}>
        {title}
      </Text>
      <Text variant="bodySmall" style={styles.emptyDesc}>
        {description}
      </Text>
    </Surface>
  );
}

export function MobileErrorBanner({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <Surface style={styles.errorBox} elevation={1}>
      <Ionicons name="alert-circle-outline" size={18} color="#FFB4C0" />
      <Text variant="bodySmall" style={styles.errorText}>
        {message}
      </Text>
      {onRetry && (
        <Button
          mode="contained"
          compact
          buttonColor={colors.bearish}
          textColor="#ffffff"
          onPress={onRetry}
          style={styles.retryBtn}
          labelStyle={styles.retryText}
        >
          Retry
        </Button>
      )}
    </Surface>
  );
}

const UNAVAILABLE_REASONS: Record<string, string> = {
  FUNDAMENTALS_NOT_CONNECTED: 'Fundamentals data is not connected yet. No numbers are shown for this screener.',
};

export function unavailableReason(reason?: string): string {
  return (reason && UNAVAILABLE_REASONS[reason]) || 'This data is not available right now.';
}

/** Where a result came from and how fresh it is (Phase 2: every response carries these labels). */
export function SourceBadge({ source, freshness, label }: { source: string; freshness: string; label?: string }) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
      <StatusBadge label={`Source: ${source}`} tone="info" />
      <StatusBadge label={freshness} tone="warning" />
      {label && label !== freshness && <StatusBadge label={label} tone="info" />}
    </View>
  );
}

/** Replaces numbers for a preset whose inputs are not connected (Phase 2 D1). */
export function UnavailableCard({ title, reason }: { title: string; reason?: string }) {
  return (
    <Surface style={styles.emptyBox} elevation={0}>
      <Text variant="titleSmall" style={styles.emptyTitle}>{title} is unavailable</Text>
      <Text variant="bodySmall" style={styles.emptyDesc}>{unavailableReason(reason)}</Text>
    </Surface>
  );
}

export function StatusBadge({
  label,
  tone = 'info',
}: {
  label: string;
  tone?: 'bullish' | 'bearish' | 'warning' | 'info';
}) {
  const palette = {
    bullish: { bg: tints.bullish, fg: colors.bullish },
    bearish: { bg: tints.bearish, fg: colors.bearish },
    warning: { bg: tints.warning, fg: colors.warning },
    info: { bg: tints.brand, fg: colors.brandPrimaryHover },
  }[tone];

  return (
    <View style={[styles.badge, { backgroundColor: palette.bg }]}>
      <Text style={[styles.badgeText, { color: palette.fg }]}>{label}</Text>
    </View>
  );
}

/** Rounded surface used for every content block. `glow` adds a soft brand halo. */
export function SurfaceCard({
  children,
  style,
  glow,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  glow?: boolean;
}) {
  return (
    <Surface style={[styles.card, glow && styles.cardGlow, style]} elevation={glow ? 2 : 1}>
      {children}
    </Surface>
  );
}

/** Section title with an optional right-aligned action link. */
export function SectionHeader({
  title,
  action,
  onAction,
}: {
  title: string;
  action?: string;
  onAction?: () => void;
}) {
  return (
    <View style={styles.sectionRow}>
      <Text variant="titleMedium" style={styles.sectionTitle}>
        {title}
      </Text>
      {action && (
        <Pressable onPress={onAction} hitSlop={8}>
          <Text style={styles.sectionAction}>{action}</Text>
        </Pressable>
      )}
    </View>
  );
}

/** Pill chip for filters / segmented controls. */
export function Chip({
  label,
  active,
  onPress,
}: {
  label: string;
  active?: boolean;
  onPress?: () => void;
}) {
  return (
    <PaperChip
      mode="outlined"
      selected={Boolean(active)}
      onPress={onPress}
      showSelectedCheck={false}
      style={[styles.chip, active && styles.chipActive]}
      textStyle={[styles.chipText, active && styles.chipTextActive]}
    >
      {label}
    </PaperChip>
  );
}

/** Round monogram avatar for a stock / fund symbol. */
export function SymbolAvatar({ symbol, tone }: { symbol: string; tone?: 'up' | 'down' }) {
  const bg = tone === 'up' ? tints.bullish : tone === 'down' ? tints.bearish : tints.brand;
  const fg = tone === 'up' ? colors.bullish : tone === 'down' ? colors.bearish : colors.brandPrimaryHover;
  return (
    <View style={[styles.avatar, { backgroundColor: bg }]}>
      <Text style={[styles.avatarText, { color: fg }]}>{symbol.slice(0, 2).toUpperCase()}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  loaderBox: {
    padding: spacing.xxl,
    backgroundColor: colors.bgSurface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
    minHeight: 150,
  },
  loaderText: { color: colors.textSecondary, fontSize: 13, fontWeight: '500' },
  emptyBox: {
    padding: spacing.xl,
    backgroundColor: tints.glass,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.borderSubtle,
    alignItems: 'center',
    gap: 8,
  },
  emptyIconWrap: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: tints.brand,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 2,
  },
  emptyTitle: { color: colors.textPrimary, fontWeight: '700' },
  emptyDesc: { color: colors.textSecondary, textAlign: 'center' },
  errorBox: {
    padding: spacing.md,
    backgroundColor: tints.bearish,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: 'rgba(255, 92, 122, 0.45)',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    minHeight: 48,
  },
  errorText: { color: '#FFB4C0', flex: 1 },
  retryBtn: { borderRadius: radii.full },
  retryText: { fontSize: 12, fontWeight: '700', marginVertical: 4, marginHorizontal: 10 },
  badge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radii.full,
    alignSelf: 'flex-start',
  },
  badgeText: { fontSize: 12, fontWeight: '700', letterSpacing: 0.3 },
  card: {
    backgroundColor: colors.bgSurface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  cardGlow: {
    borderColor: 'rgba(124, 108, 255, 0.45)',
    shadowColor: colors.brandPrimary,
    shadowOpacity: 0.35,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 6 },
  },
  sectionRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  sectionTitle: { color: colors.textPrimary, fontWeight: '800', letterSpacing: -0.3 },
  sectionAction: { color: colors.brandPrimaryHover, fontSize: 13, fontWeight: '700' },
  chip: {
    backgroundColor: colors.bgSurface,
    borderColor: colors.borderSubtle,
    borderRadius: radii.full,
  },
  chipActive: { backgroundColor: tints.brand, borderColor: colors.brandPrimary },
  chipText: { color: colors.textSecondary, fontSize: 13, fontWeight: '600' },
  chipTextActive: { color: colors.textPrimary },
  avatar: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontSize: 13, fontWeight: '800' },
});
