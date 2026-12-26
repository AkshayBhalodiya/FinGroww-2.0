import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'expo-router';
import {
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Button, Surface, TextInput } from 'react-native-paper';
import { Ionicons } from '@expo/vector-icons';
import { SetupCategory, SetupDirection, SetupItem, TradeMode } from '@atp/types';
import { colors, radii, spacing, tints } from '@atp/ui-tokens';
import { mobileApiClient } from '../src/lib/secure-api';
import {
  Chip,
  MobileEmptyState,
  MobileErrorBanner,
  MobileLoader,
  StatusBadge,
} from '../src/components/MobilePrimitives';
import { TradePlan } from '../src/components/MobileCharts';

const categories: Array<{ label: string; value?: SetupCategory }> = [
  { label: 'All', value: undefined },
  { label: 'Stocks', value: SetupCategory.STOCKS },
  { label: 'Index Opt', value: SetupCategory.INDEX_OPTIONS },
  { label: 'Swing', value: SetupCategory.SWING },
];

export default function TradeDeskScreen() {
  const router = useRouter();
  const [setups, setSetups] = useState<SetupItem[]>([]);
  const [category, setCategory] = useState<SetupCategory | undefined>(undefined);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<SetupItem | null>(null);
  const [quantity, setQuantity] = useState('10');
  const [applying, setApplying] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const loadSetups = useCallback(async () => {
    try {
      const res = await mobileApiClient.listSetups({ category });
      setSetups(res.data);
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [category]);

  useEffect(() => {
    setLoading(true);
    void loadSetups();
  }, [loadSetups]);

  async function onRefresh() {
    setRefreshing(true);
    await loadSetups();
    setRefreshing(false);
  }

  async function onConfirmApply() {
    if (!selected) return;
    setApplying(true);
    setError(null);
    try {
      const res = await mobileApiClient.applySetup(selected.id, {
        mode: TradeMode.PAPER,
        quantity: Math.max(1, Number(quantity) || 1),
        userAcknowledgedRisk: true,
        idempotencyKey: `${selected.id}-mob-${Date.now()}`,
      });
      setStatusMessage(`Applied ${selected.symbol} (${res.data.mode}, no broker order placed)`);
      setSelected(null);
    } catch (err) {
      setError((err as Error).message);
      setSelected(null);
    } finally {
      setApplying(false);
    }
  }

  return (
    <View style={styles.root}>
      <Pressable onPress={() => router.push('/paper-trading')}>
        <Surface style={styles.paperTerminalLink} elevation={1}>
          <View>
            <Text style={styles.paperTerminalTitle}>Paper trading terminal</Text>
            <Text style={styles.paperTerminalSubtitle}>Practice with virtual funds · no live orders</Text>
          </View>
          <Ionicons name="chevron-forward" size={20} color={colors.brandPrimaryHover} />
        </Surface>
      </Pressable>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.chipsScroll}
        contentContainerStyle={styles.chipsRow}
      >
        {categories.map((c) => (
          <Chip
            key={c.label}
            label={c.label}
            active={category === c.value}
            onPress={() => setCategory(c.value)}
          />
        ))}
      </ScrollView>

      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.brandPrimary} />
        }
      >
        {statusMessage && (
          <View style={styles.successBanner}>
            <Text style={styles.successText}>{statusMessage}</Text>
          </View>
        )}
        {error && <MobileErrorBanner message={error} onRetry={loadSetups} />}

        {loading ? (
          <MobileLoader label="Loading AI Trade Desk setups..." />
        ) : setups.length === 0 ? (
          <MobileEmptyState
            title="No active setups"
            description="Try another category or pull down to refresh."
          />
        ) : (
          setups.map((s) => {
            const isBuy = s.direction === SetupDirection.BUY;
            return (
              <Surface key={s.id} style={styles.card} elevation={1}>
                <View style={styles.header}>
                  <View style={styles.titleGroup}>
                    <Text style={styles.title}>{s.symbol}</Text>
                    <StatusBadge
                      label={`${s.direction} • ${s.timeframe}`}
                      tone={isBuy ? 'bullish' : 'bearish'}
                    />
                  </View>
                  <Text style={styles.score}>{s.score}/100</Text>
                </View>

                <Text style={styles.strategy}>{s.strategyType}</Text>

                <View style={styles.levelsGrid}>
                  <View style={styles.levelBox}>
                    <Text style={styles.levelLabel}>ENTRY</Text>
                    <Text style={styles.levelValue}>
                      {s.entryZone.min}-{s.entryZone.max}
                    </Text>
                  </View>
                  <View style={styles.levelBox}>
                    <Text style={styles.levelLabel}>STOP</Text>
                    <Text style={[styles.levelValue, { color: colors.bearish }]}>{s.stopLoss}</Text>
                  </View>
                  <View style={styles.levelBox}>
                    <Text style={styles.levelLabel}>R:R</Text>
                    <Text style={[styles.levelValue, { color: colors.bullish }]}>
                      {s.riskReward}:1
                    </Text>
                  </View>
                </View>

                <TradePlan direction={s.direction as 'BUY' | 'SELL'} stop={s.stopLoss} entryMin={s.entryZone.min} entryMax={s.entryZone.max} targets={s.targets} />

                {s.rationale[0] && <Text style={styles.rationale}>• {s.rationale[0]}</Text>}
                <Text style={styles.invalidation}>Invalidation: {s.invalidationCondition}</Text>

                <View style={styles.footer}>
                  <Text style={styles.freshness}>
                    {s.freshness} • {s.source}
                  </Text>
                  <Button
                    mode="contained"
                    compact
                    buttonColor={colors.brandPrimary}
                    textColor="#ffffff"
                    onPress={() => setSelected(s)}
                    style={styles.applyBtn}
                    labelStyle={styles.applyText}
                  >
                    Apply Setup
                  </Button>
                </View>
              </Surface>
            );
          })
        )}
      </ScrollView>

      <Modal visible={Boolean(selected)} transparent animationType="slide">
        <View style={styles.modalBackdrop}>
          <Surface style={styles.modalCard} elevation={4}>
            <Text style={styles.modalTitle}>Apply {selected?.symbol}</Text>
            <Text style={styles.modalSub}>
              Paper / Tracking mode only — never places a live broker order.
            </Text>
            <TextInput
              mode="outlined"
              label="Quantity"
              value={quantity}
              onChangeText={setQuantity}
              keyboardType="number-pad"
              outlineColor={colors.borderSubtle}
              activeOutlineColor={colors.brandPrimary}
              textColor={colors.textPrimary}
              style={{ backgroundColor: colors.bgPrimary }}
            />
            <View style={styles.modalActions}>
              <Button
                mode="outlined"
                onPress={() => setSelected(null)}
                textColor={colors.textSecondary}
                style={[styles.modalBtn, { borderColor: colors.borderSubtle }]}
              >
                Cancel
              </Button>
              <Button
                mode="contained"
                onPress={onConfirmApply}
                loading={applying}
                disabled={applying}
                buttonColor={colors.brandPrimary}
                textColor="#ffffff"
                style={styles.modalBtn}
              >
                Confirm Paper Trade
              </Button>
            </View>
          </Surface>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bgPrimary },
  paperTerminalLink: {
    marginHorizontal: spacing.lg,
    marginTop: spacing.md,
    padding: spacing.md,
    borderRadius: radii.md,
    backgroundColor: colors.bgSurface,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  paperTerminalTitle: { color: colors.textPrimary, fontSize: 13, fontWeight: '800' },
  paperTerminalSubtitle: { color: colors.textSecondary, fontSize: 12, marginTop: 3 },
  paperTerminalArrow: { color: colors.brandPrimary, fontSize: 24, fontWeight: '700' },
  chipsScroll: { maxHeight: 54, borderBottomWidth: 1, borderBottomColor: colors.borderSubtle },
  chipsRow: { paddingHorizontal: spacing.lg, paddingVertical: 10, gap: 8, alignItems: 'center' },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: colors.bgSurface,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  chipActive: { backgroundColor: tints.brand, borderColor: colors.brandPrimary },
  chipText: { color: colors.textSecondary, fontSize: 12, fontWeight: '600' },
  chipTextActive: { color: '#FFFFFF' },
  container: { flex: 1 },
  content: { padding: spacing.lg, gap: spacing.lg, paddingBottom: 32 },
  card: {
    backgroundColor: colors.bgSurface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    padding: spacing.lg,
    gap: 10,
  },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  titleGroup: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { color: colors.textPrimary, fontSize: 17, fontWeight: '800' },
  score: { color: colors.info, fontSize: 13, fontWeight: '700' },
  strategy: { color: colors.textSecondary, fontSize: 13, fontWeight: '600' },
  levelsGrid: { flexDirection: 'row', gap: 8 },
  levelBox: {
    flex: 1,
    backgroundColor: colors.bgElevated,
    borderRadius: radii.md,
    padding: 8,
    gap: 2,
  },
  levelLabel: { color: colors.textMuted, fontSize: 11, fontWeight: '700' },
  levelValue: { color: colors.textPrimary, fontSize: 13, fontWeight: '700', fontVariant: ['tabular-nums'] },
  rationale: { color: colors.textSecondary, fontSize: 12, lineHeight: 17 },
  invalidation: { color: colors.warning, fontSize: 12 },
  footer: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 4 },
  freshness: { color: colors.textMuted, fontSize: 12 },
  applyBtn: {
    backgroundColor: colors.brandPrimary,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: radii.full,
  },
  applyText: { color: '#FFFFFF', fontSize: 12, fontWeight: '700' },
  successBanner: {
    padding: spacing.md,
    borderRadius: radii.md,
    backgroundColor: 'rgba(45, 212, 160, 0.14)',
    borderWidth: 1,
    borderColor: colors.bullish,
  },
  successText: { color: colors.bullish, fontSize: 13, fontWeight: '600' },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.65)', justifyContent: 'flex-end' },
  modalCard: {
    backgroundColor: colors.bgSurface,
    borderTopLeftRadius: radii.lg,
    borderTopRightRadius: radii.lg,
    padding: spacing.xl,
    gap: spacing.md,
    borderTopWidth: 1,
    borderColor: colors.borderSubtle,
  },
  modalTitle: { color: colors.textPrimary, fontSize: 18, fontWeight: '800' },
  modalSub: { color: colors.textSecondary, fontSize: 13 },
  input: {
    backgroundColor: colors.bgElevated,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: radii.md,
    color: colors.textPrimary,
    padding: spacing.md,
  },
  modalActions: { flexDirection: 'row', gap: 10 },
  modalBtn: { flex: 1, paddingVertical: 12, borderRadius: radii.full, alignItems: 'center' },
  cancelBtn: { backgroundColor: colors.bgElevated },
  confirmBtn: { backgroundColor: colors.bullish },
  cancelText: { color: colors.textPrimary, fontWeight: '700' },
  confirmText: { color: '#FFFFFF', fontWeight: '700' },
});
