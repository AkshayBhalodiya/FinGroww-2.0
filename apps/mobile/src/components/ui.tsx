import React, { useCallback, useEffect, useState } from 'react';
import {
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TextInputProps,
  View,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { colors, radii, spacing, tints } from '@atp/ui-tokens';
import { getAccessToken, onSessionChange } from '../lib/secure-api';
import { MobileLoader } from './MobilePrimitives';

export type IconName = React.ComponentProps<typeof Ionicons>['name'];

export const inr = (n: number) => `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
export const signedInr = (n: number) => `${n >= 0 ? '+' : '−'}${inr(Math.abs(n))}`;
export const pnlColor = (n: number) => (n >= 0 ? colors.bullish : colors.bearish);
// Readable names for feed codes. Sample and estimated data must stay labelled as such.
const sourceNames: Record<string, string> = {
  YAHOO_NSE_FEED: 'Yahoo (NSE)',
  YAHOO_DEV: 'Yahoo (development)',
  NSE_AND_YAHOO: 'NSE and Yahoo',
  NSE_CHARTING: 'NSE charting',
  YAHOO_SPOT_VIX_BS: 'Estimated from Yahoo spot + VIX',
  BLACK_SCHOLES_MODEL: 'Estimated (model)',
  LIVE_STRATEGY_SCANNER: 'Live scanner',
  CURATED_MVP_FEED: 'Sample data',
  CURATED_NEWS_FEED: 'Sample headlines',
  SYNTHETIC_FIXTURE: 'Synthetic test data',
};
export const sourceName = (code: string) => sourceNames[code] ?? code;
export const dateTime = (iso: string) => new Date(iso).toLocaleString('en-IN');

/** null while checking. Re-checked every time the screen is opened, because tab screens stay mounted. */
export function useSession(): boolean | null {
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  useEffect(() => onSessionChange(setSignedIn), []);
  useFocusEffect(
    useCallback(() => {
      let alive = true;
      void getAccessToken().then((t) => alive && setSignedIn(Boolean(t)));
      return () => {
        alive = false;
      };
    }, []),
  );
  return signedIn;
}

/** Runs one action at a time with a shared busy flag, error and success message. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const run = useCallback(async (action: () => Promise<string | void>) => {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const done = await action();
      if (done) setMessage(done);
      return true;
    } catch (err) {
      setError((err as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }, []);
  return { busy, error, message, run, setError, setMessage };
}

export function Screen({
  children,
  onRefresh,
}: {
  children: React.ReactNode;
  onRefresh?: () => Promise<unknown> | void;
}) {
  const [refreshing, setRefreshing] = useState(false);
  return (
    <ScrollView
      style={s.screen}
      contentContainerStyle={s.screenContent}
      keyboardShouldPersistTaps="handled"
      refreshControl={
        onRefresh ? (
          <RefreshControl
            refreshing={refreshing}
            tintColor={colors.brandPrimary}
            onRefresh={async () => {
              setRefreshing(true);
              await onRefresh();
              setRefreshing(false);
            }}
          />
        ) : undefined
      }
    >
      {children}
    </ScrollView>
  );
}

/** Shows a sign-in prompt instead of the children until there is a session. */
export function SignInGate({ signedIn, what, children }: { signedIn: boolean | null; what: string; children: React.ReactNode }) {
  const router = useRouter();
  if (signedIn === null) return <MobileLoader label="Checking your session..." />;
  if (signedIn) return <>{children}</>;
  return (
    <Card title={`Sign in to use ${what}`} subtitle="This is private to your account.">
      <Button label="Sign in or create account" onPress={() => router.push('/login')} />
    </Card>
  );
}

export function Card({ title, subtitle, children }: { title?: string; subtitle?: string; children?: React.ReactNode }) {
  return (
    <View style={s.card}>
      {title ? <Text style={s.cardTitle}>{title}</Text> : null}
      {subtitle ? <Text style={s.muted}>{subtitle}</Text> : null}
      {children}
    </View>
  );
}

export function Muted({ children, color }: { children: React.ReactNode; color?: string }) {
  return <Text style={[s.muted, color ? { color } : null]}>{children}</Text>;
}

export function Strong({ children, color }: { children: React.ReactNode; color?: string }) {
  return <Text style={[s.strong, color ? { color } : null]}>{children}</Text>;
}

export function Notice({ tone = 'info', children }: { tone?: 'info' | 'warning' | 'success' | 'error'; children: React.ReactNode }) {
  const look = {
    info: [tints.brand, colors.textSecondary],
    warning: [tints.warning, colors.warning],
    success: [tints.bullish, colors.bullish],
    error: [tints.bearish, '#FFB4C0'],
  }[tone];
  return (
    <View style={[s.notice, { backgroundColor: look[0] }]} accessibilityRole={tone === 'error' ? 'alert' : undefined}>
      <Text style={{ color: look[1], fontSize: 13, lineHeight: 18 }}>{children}</Text>
    </View>
  );
}

export function Field({ label, style, ...props }: TextInputProps & { label?: string }) {
  return (
    <View style={s.field}>
      {label ? <Text style={s.label}>{label}</Text> : null}
      <TextInput
        accessibilityLabel={label ?? props.placeholder}
        placeholderTextColor={colors.textMuted}
        {...props}
        style={[s.input, props.multiline && s.multiline, props.editable === false && s.disabled, style]}
      />
    </View>
  );
}

export function Row2({ children }: { children: React.ReactNode }) {
  return <View style={s.row2}>{children}</View>;
}

export function Button({
  label,
  onPress,
  variant = 'primary',
  disabled,
  small,
  icon,
  flex,
}: {
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'buy' | 'sell';
  disabled?: boolean;
  small?: boolean;
  icon?: IconName;
  flex?: boolean;
}) {
  const bg = { primary: colors.brandPrimary, secondary: colors.bgElevated, buy: colors.bullish, sell: colors.bearish }[variant];
  const fg = variant === 'buy' ? '#042f1e' : variant === 'secondary' ? colors.textPrimary : '#FFFFFF';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: Boolean(disabled) }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        s.button,
        { backgroundColor: bg },
        variant === 'secondary' && s.buttonSecondary,
        small && s.buttonSmall,
        flex && s.flex,
        (disabled || pressed) && s.disabled,
      ]}
    >
      {icon ? <Ionicons name={icon} size={16} color={fg} /> : null}
      <Text style={[s.buttonText, { color: fg }]}>{label}</Text>
    </Pressable>
  );
}

export function Choices<T extends string>({
  label,
  options,
  value,
  onChange,
  scroll,
}: {
  label?: string;
  options: Array<{ value: T; label: string }>;
  value: T;
  onChange: (value: T) => void;
  scroll?: boolean;
}) {
  const chips = options.map((o) => {
    const active = o.value === value;
    return (
      <Pressable
        key={o.value}
        accessibilityRole="button"
        accessibilityState={{ selected: active }}
        onPress={() => onChange(o.value)}
        style={[s.chip, active && s.chipActive]}
      >
        <Text style={[s.chipText, active && s.chipTextActive]}>{o.label}</Text>
      </Pressable>
    );
  });
  return (
    <View style={s.field}>
      {label ? <Text style={s.label}>{label}</Text> : null}
      {scroll ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chipRow}>
          {chips}
        </ScrollView>
      ) : (
        <View style={[s.chipRow, s.wrap]}>{chips}</View>
      )}
    </View>
  );
}

export function Toggle({ label, hint, value, onChange }: { label: string; hint?: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <View style={s.toggle}>
      <View style={s.flex}>
        <Text style={s.strong}>{label}</Text>
        {hint ? <Text style={s.muted}>{hint}</Text> : null}
      </View>
      <Switch accessibilityLabel={label} value={value} onValueChange={onChange} trackColor={{ true: colors.brandPrimary, false: colors.bgElevated }} />
    </View>
  );
}

export function Metrics({ items }: { items: Array<{ label: string; value: string; color?: string }> }) {
  return (
    <View style={[s.chipRow, s.wrap]}>
      {items.map((m) => (
        <View key={m.label} style={s.metric}>
          <Text style={s.label}>{m.label}</Text>
          <Text style={[s.metricValue, m.color ? { color: m.color } : null]} numberOfLines={1} adjustsFontSizeToFit>
            {m.value}
          </Text>
        </View>
      ))}
    </View>
  );
}

export function ListRow({
  title,
  subtitle,
  right,
  onPress,
}: {
  title: string;
  subtitle?: string;
  right?: React.ReactNode;
  onPress?: () => void;
}) {
  const body = (
    <>
      <View style={s.flex}>
        <Text style={s.strong}>{title}</Text>
        {subtitle ? <Text style={s.muted}>{subtitle}</Text> : null}
      </View>
      {right ?? (onPress ? <Ionicons name="chevron-forward" size={18} color={colors.textMuted} /> : null)}
    </>
  );
  // A row with its own buttons must not itself be a (disabled) button around them.
  if (!onPress) return <View style={s.listRow}>{body}</View>;
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [s.listRow, pressed && s.disabled]}>
      {body}
    </Pressable>
  );
}

/** Bottom sheet for forms and confirmations (Alert.alert has no buttons in the web preview). */
export function Sheet({
  visible,
  title,
  onClose,
  children,
}: {
  visible: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={s.backdrop}>
        <Pressable style={s.flex} accessibilityLabel="Close" onPress={onClose} />
        <ScrollView style={s.sheet} contentContainerStyle={s.sheetContent} keyboardShouldPersistTaps="handled">
          <Text style={s.cardTitle}>{title}</Text>
          {children}
        </ScrollView>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bgPrimary },
  screenContent: { padding: spacing.lg, gap: spacing.lg, paddingBottom: 40 },
  card: { backgroundColor: colors.bgSurface, borderRadius: radii.lg, borderWidth: 1, borderColor: colors.borderSubtle, padding: spacing.lg, gap: spacing.md },
  cardTitle: { color: colors.textPrimary, fontSize: 16, fontWeight: '800' },
  muted: { color: colors.textSecondary, fontSize: 12, lineHeight: 17 },
  strong: { color: colors.textPrimary, fontSize: 14, fontWeight: '700' },
  notice: { padding: spacing.md, borderRadius: radii.md },
  field: { gap: 6, flexGrow: 1, minWidth: 0 },
  label: { color: colors.textMuted, fontSize: 11, fontWeight: '800', textTransform: 'uppercase' },
  input: { minHeight: 46, paddingHorizontal: spacing.md, paddingVertical: 10, borderRadius: radii.md, backgroundColor: colors.bgElevated, borderWidth: 1, borderColor: colors.borderSubtle, color: colors.textPrimary, fontSize: 15 },
  multiline: { minHeight: 90, textAlignVertical: 'top' },
  row2: { flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-end' },
  button: { minHeight: 46, paddingHorizontal: spacing.lg, borderRadius: radii.full, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center' },
  buttonSecondary: { borderWidth: 1, borderColor: colors.borderSubtle },
  buttonSmall: { minHeight: 38, paddingHorizontal: spacing.md, alignSelf: 'flex-start' },
  buttonText: { fontSize: 13, fontWeight: '800' },
  disabled: { opacity: 0.55 },
  flex: { flex: 1, minWidth: 0 },
  wrap: { flexWrap: 'wrap' },
  chipRow: { flexDirection: 'row', gap: spacing.sm },
  chip: { minHeight: 36, justifyContent: 'center', paddingHorizontal: 14, borderRadius: radii.full, backgroundColor: colors.bgElevated, borderWidth: 1, borderColor: colors.borderSubtle },
  chipActive: { backgroundColor: tints.brand, borderColor: colors.brandPrimary },
  chipText: { color: colors.textSecondary, fontSize: 13, fontWeight: '700' },
  chipTextActive: { color: colors.textPrimary },
  toggle: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 40 },
  metric: { flexGrow: 1, flexBasis: '30%', padding: spacing.md, borderRadius: radii.md, backgroundColor: colors.bgElevated, gap: 4 },
  metricValue: { color: colors.textPrimary, fontSize: 16, fontWeight: '800', fontVariant: ['tabular-nums'] },
  listRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.borderSubtle },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.65)', justifyContent: 'flex-end' },
  sheet: { flexGrow: 0, maxHeight: '85%', backgroundColor: colors.bgSurface, borderTopLeftRadius: radii.lg, borderTopRightRadius: radii.lg },
  sheetContent: { padding: spacing.xl, gap: spacing.md },
});
