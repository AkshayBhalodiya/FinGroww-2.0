import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { AdvancedAlertRuleItem, AlertRuleItem } from '@atp/types';
import { colors, radii, spacing, tints } from '@atp/ui-tokens';
import { mobileApiClient } from '../src/lib/secure-api';

export default function AlertsScreen() {
  const [alerts, setAlerts] = useState<AlertRuleItem[]>([]);
  const [advanced, setAdvanced] = useState<AdvancedAlertRuleItem[]>([]);
  const [symbol, setSymbol] = useState('NIFTY');
  const [above, setAbove] = useState('25000');
  const [below, setBelow] = useState('24000');
  const [logic, setLogic] = useState<'AND' | 'OR'>('OR');
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    Promise.all([mobileApiClient.listAlerts(), mobileApiClient.listAdvancedAlerts()])
      .then(([a, adv]) => {
        setAlerts(a.data);
        setAdvanced(adv.data);
        setError(null);
      })
      .catch((err) => setError((err as Error).message));
  }, []);

  useEffect(load, [load]);

  async function onCreate() {
    setError(null);
    try {
      await mobileApiClient.createAdvancedAlert({
        symbol,
        logic,
        cooldownMinutes: 60,
        conditions: [
          { conditionType: 'PRICE_ABOVE', targetValue: Number(above) },
          { conditionType: 'PRICE_BELOW', targetValue: Number(below) },
        ],
      });
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <ScrollView style={styles.container} contentContainerStyle={{ gap: spacing.md, paddingBottom: 24 }}>
      <View style={styles.card}>
        <Text style={styles.title}>Advanced alert</Text>
        <TextInput value={symbol} onChangeText={setSymbol} style={styles.input} placeholder="Symbol" placeholderTextColor={colors.textSecondary} autoCapitalize="characters" />
        <TextInput value={above} onChangeText={setAbove} style={styles.input} keyboardType="numeric" placeholder="Price above" placeholderTextColor={colors.textSecondary} />
        <TextInput value={below} onChangeText={setBelow} style={styles.input} keyboardType="numeric" placeholder="Price below" placeholderTextColor={colors.textSecondary} />
        <View style={styles.row}>
          {(['OR', 'AND'] as const).map((l) => (
            <Pressable key={l} onPress={() => setLogic(l)} style={[styles.chip, logic === l && styles.chipActive]}>
              <Text style={styles.chipText}>{l}</Text>
            </Pressable>
          ))}
          <Pressable onPress={onCreate} style={[styles.chip, styles.chipActive]}>
            <Text style={styles.chipText}>Arm alert</Text>
          </Pressable>
        </View>
        {error && <Text style={{ color: colors.bearish }}>{error}</Text>}
      </View>

      {advanced.map((a) => (
        <View key={a.id} style={styles.card}>
          <Text style={styles.title}>{a.symbol}</Text>
          <Text style={styles.sub}>
            {a.conditions.map((c) => `${c.conditionType} ${c.targetValue}`).join(` ${a.logic} `)} • cooldown {a.cooldownMinutes}m
          </Text>
          <Pressable onPress={() => mobileApiClient.deleteAlert(a.id).then(load)} style={styles.chip}>
            <Text style={styles.chipText}>Delete</Text>
          </Pressable>
        </View>
      ))}

      {alerts.map((a) => (
        <View key={a.id} style={styles.card}>
          <Text style={styles.title}>{a.symbol}</Text>
          <Text style={styles.sub}>{a.conditionType} @ {a.targetValue}{a.isActive ? '' : ' • triggered'}</Text>
          <Pressable onPress={() => mobileApiClient.deleteAlert(a.id).then(load)} style={styles.chip}>
            <Text style={styles.chipText}>Delete</Text>
          </Pressable>
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: spacing.lg, backgroundColor: colors.bgPrimary },
  card: { backgroundColor: colors.bgSurface, borderRadius: radii.lg, borderWidth: 1, borderColor: colors.borderSubtle, padding: spacing.lg, gap: 8 },
  title: { color: colors.textPrimary, fontSize: 16, fontWeight: '800' },
  sub: { color: colors.textSecondary, fontSize: 13 },
  input: { color: colors.textPrimary, borderWidth: 1, borderColor: colors.borderSubtle, borderRadius: radii.md, padding: 8 },
  row: { flexDirection: 'row', gap: spacing.sm, alignItems: 'center' },
  chip: { paddingVertical: 6, paddingHorizontal: 12, borderRadius: radii.full, backgroundColor: colors.bgSurface, borderWidth: 1, borderColor: colors.borderSubtle, alignSelf: 'flex-start' },
  chipActive: { borderWidth: 1, borderColor: colors.brandPrimary, backgroundColor: tints.brand },
  chipText: { color: colors.textPrimary, fontWeight: '700', fontSize: 12 },
});
