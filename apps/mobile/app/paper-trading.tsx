import { useCallback, useRef, useState } from 'react';
import { useFocusEffect, useRouter } from 'expo-router';
import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { PaperAccountDto, PaperOrderDto, PaperPositionDto, SetupDirection } from '@atp/types';
import { createClientOrderId } from '@atp/api-client';
import { colors, radii, spacing, tints } from '@atp/ui-tokens';
import { getAccessToken, mobileApiClient } from '../src/lib/secure-api';
import { BarList, SplitBar } from '../src/components/MobileCharts';
import { MobileEmptyState, MobileErrorBanner, MobileLoader } from '../src/components/MobilePrimitives';

export default function PaperTradingScreen() {
  const router = useRouter();
  const [accounts, setAccounts] = useState<PaperAccountDto[]>([]);
  const [account, setAccount] = useState<PaperAccountDto | null>(null);
  const [orders, setOrders] = useState<PaperOrderDto[]>([]);
  const [positions, setPositions] = useState<PaperPositionDto[]>([]);
  const [symbol, setSymbol] = useState('RELIANCE');
  const [quantity, setQuantity] = useState('10');
  const [referencePrice, setReferencePrice] = useState('');
  const [signedIn, setSignedIn] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pendingOrderRequest = useRef<{ fingerprint: string; clientOrderId: string } | null>(null);

  const loadAccountData = useCallback(async (accountId?: string) => {
    const accountResponse = await mobileApiClient.listPaperAccounts();
    setAccounts(accountResponse.data);
    const selected = accountResponse.data.find((item) => item.id === accountId) ?? accountResponse.data[0];
    if (!selected) {
      setAccount(null);
      setOrders([]);
      setPositions([]);
      return;
    }

    const [accountResult, orderResult, positionResult] = await Promise.all([
      mobileApiClient.getPaperAccount(selected.id),
      mobileApiClient.listPaperOrders(selected.id),
      mobileApiClient.listPaperPositions(selected.id),
    ]);
    setAccount(accountResult.data);
    setOrders(orderResult.data);
    setPositions(positionResult.data);
  }, []);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      async function loadForCurrentSession() {
        setLoading(true);
        setError(null);
        try {
          const token = await getAccessToken();
          if (!active) return;
          setSignedIn(Boolean(token));
          if (token) await loadAccountData();
          else {
            setAccounts([]);
            setAccount(null);
            setOrders([]);
            setPositions([]);
          }
        } catch (err) {
          if (active) setError((err as Error).message);
        } finally {
          if (active) setLoading(false);
        }
      }
      void loadForCurrentSession();
      return () => {
        active = false;
      };
    }, [loadAccountData]),
  );

  async function onRefresh() {
    setRefreshing(true);
    setError(null);
    try {
      await loadAccountData(account?.id);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setRefreshing(false);
    }
  }

  async function onCreateAccount() {
    setWorking(true);
    setError(null);
    try {
      const response = await mobileApiClient.createPaperAccount('Virtual Desk', 100000);
      await loadAccountData(response.data.id);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setWorking(false);
    }
  }

  async function onSubmitOrder(side: SetupDirection) {
    const parsedQuantity = Number(quantity);
    const parsedPrice = Number(referencePrice);
    if (!account) return;
    if (
      !symbol.trim() ||
      !Number.isInteger(parsedQuantity) ||
      parsedQuantity < 1 ||
      !Number.isFinite(parsedPrice) ||
      parsedPrice < 0.05
    ) {
      setError('Enter a symbol, a whole-number quantity, and a reference price of at least ₹0.05.');
      return;
    }

    setWorking(true);
    setError(null);
    try {
      const fingerprint = JSON.stringify([
        account.id,
        symbol.trim().toUpperCase(),
        side,
        parsedQuantity,
        parsedPrice,
      ]);
      if (pendingOrderRequest.current?.fingerprint !== fingerprint) {
        pendingOrderRequest.current = { fingerprint, clientOrderId: createClientOrderId() };
      }
      const requestId = pendingOrderRequest.current.clientOrderId;
      await mobileApiClient.submitPaperOrder({
        accountId: account.id,
        symbol: symbol.trim().toUpperCase(),
        side,
        orderType: 'MARKET',
        quantity: parsedQuantity,
        requestedPrice: parsedPrice,
        clientOrderId: requestId,
      });
      pendingOrderRequest.current = null;
      await loadAccountData(account.id);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setWorking(false);
    }
  }

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={onRefresh}
          tintColor={colors.brandPrimary}
          enabled={signedIn && Boolean(account)}
        />
      }
    >
      <View style={styles.notice}>
        <Text style={styles.noticeTitle}>SIMULATED · NO LIVE ORDERS</Text>
        <Text style={styles.noticeText}>
          Virtual fills include estimated slippage and charges. Nothing is sent to a broker.
        </Text>
      </View>

      {error && <MobileErrorBanner message={error} />}

      {loading ? (
        <MobileLoader label="Loading your virtual account..." />
      ) : !signedIn ? (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Sign in to save your practice account</Text>
          <Text style={styles.secondary}>Your virtual balance, positions, and order history are private to your account.</Text>
          <Pressable onPress={() => router.push('/login')} style={styles.primaryButton}>
            <Text style={styles.primaryButtonText}>Go to sign in</Text>
          </Pressable>
        </View>
      ) : !account ? (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Start with ₹1,00,000 virtual cash</Text>
          <Text style={styles.secondary}>Create your first paper account and practice without risking real capital.</Text>
          <Pressable disabled={working} onPress={onCreateAccount} style={[styles.primaryButton, working && styles.disabled]}>
            <Text style={styles.primaryButtonText}>{working ? 'Creating account...' : 'Create virtual account'}</Text>
          </Pressable>
        </View>
      ) : (
        <>
          {accounts.length > 1 && (
            <View style={styles.accountPicker}>
              <Text style={styles.sectionTitle}>Virtual accounts</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.accountRow}>
                {accounts.map((item) => (
                  <Pressable
                    key={item.id}
                    onPress={() => {
                      setLoading(true);
                      setError(null);
                      loadAccountData(item.id)
                        .catch((err) => setError((err as Error).message))
                        .finally(() => setLoading(false));
                    }}
                    style={[styles.accountChip, item.id === account.id && styles.accountChipActive]}
                  >
                    <Text style={[styles.accountChipText, item.id === account.id && styles.accountChipTextActive]}>
                      {item.name}
                    </Text>
                  </Pressable>
                ))}
              </ScrollView>
            </View>
          )}

          <View style={styles.metrics}>
            <Metric label="VIRTUAL CASH" value={`₹${account.cashBalance.toLocaleString('en-IN')}`} />
            <Metric label="REALIZED P&L" value={`₹${account.realizedPnl.toLocaleString('en-IN')}`} />
            <Metric label="CHARGES PAID" value={`₹${account.totalChargesPaid.toLocaleString('en-IN')}`} />
          </View>

          <View style={styles.card}>
            <Text style={styles.cardTitle}>Place a simulated order</Text>
            <Text style={styles.secondary}>Use a reference price; live quotes are not used for these fills.</Text>
            <TextInput
              value={symbol}
              onChangeText={setSymbol}
              autoCapitalize="characters"
              placeholder="Symbol"
              placeholderTextColor={colors.textMuted}
              style={styles.input}
            />
            <View style={styles.inputRow}>
              <TextInput
                value={quantity}
                onChangeText={setQuantity}
                keyboardType="number-pad"
                placeholder="Quantity"
                placeholderTextColor={colors.textMuted}
                style={[styles.input, styles.halfInput]}
              />
              <TextInput
                value={referencePrice}
                onChangeText={setReferencePrice}
                keyboardType="decimal-pad"
                placeholder="Reference price ₹"
                placeholderTextColor={colors.textMuted}
                style={[styles.input, styles.halfInput]}
              />
            </View>
            <View style={styles.inputRow}>
              <Pressable
                disabled={working}
                onPress={() => void onSubmitOrder(SetupDirection.BUY)}
                style={[styles.primaryButton, styles.halfButton, working && styles.disabled]}
              >
                <Text style={styles.primaryButtonText}>{working ? 'Submitting...' : 'Simulate buy'}</Text>
              </Pressable>
              <Pressable
                disabled={working}
                onPress={() => void onSubmitOrder(SetupDirection.SELL)}
                style={[styles.sellButton, styles.halfButton, working && styles.disabled]}
              >
                <Text style={styles.primaryButtonText}>Simulate sell</Text>
              </Pressable>
            </View>
          </View>

          <View style={styles.card}>
            <Text style={styles.cardTitle}>Account breakdown</Text>
            {(() => {
              const invested = positions.reduce((a, p) => a + p.quantity * p.averagePrice, 0);
              return (
                <>
                  <SplitBar parts={[
                    { label: 'Cash ₹' + Math.round(account.cashBalance).toLocaleString('en-IN'), value: Math.max(account.cashBalance, 0), color: colors.info },
                    { label: 'Invested ₹' + Math.round(invested).toLocaleString('en-IN'), value: invested, color: colors.brandPrimary },
                  ]} />
                  {positions.length > 0 && (
                    <BarList diverging format={(v) => (v >= 0 ? '+' : '−') + '₹' + Math.abs(Math.round(v)).toLocaleString('en-IN')} rows={positions.map((p) => ({ label: p.symbol, value: p.realizedPnl, sub: 'Qty ' + p.quantity }))} />
                  )}
                </>
              );
            })()}
          </View>

          <View style={styles.card}>
            <Text style={styles.cardTitle}>Open positions</Text>
            {positions.length === 0 ? (
              <MobileEmptyState title="No open positions" description="Your simulated positions will appear here." />
            ) : (
              positions.map((position) => (
                <View key={position.symbol} style={styles.listRow}>
                  <Text style={styles.primaryText}>{position.symbol} · {position.quantity}</Text>
                  <Text style={styles.secondary}>Avg ₹{position.averagePrice.toLocaleString('en-IN')} · Realized ₹{position.realizedPnl.toLocaleString('en-IN')}</Text>
                </View>
              ))
            )}
          </View>

          <View style={styles.card}>
            <Text style={styles.cardTitle}>Recent simulated orders</Text>
            {orders.length === 0 ? (
              <MobileEmptyState title="No orders yet" description="Simulated fills will show up here." />
            ) : (
              orders.map((order) => (
                <View key={order.id} style={styles.listRow}>
                  <Text style={[styles.primaryText, { color: order.side === SetupDirection.BUY ? colors.bullish : colors.bearish }]}>
                    {order.side} {order.quantity} {order.symbol}
                  </Text>
                  <Text style={styles.secondary}>
                    Fill ₹{order.fillPrice?.toLocaleString('en-IN') ?? '—'} · Charges ₹{order.charges.toLocaleString('en-IN')} · {order.status}
                  </Text>
                </View>
              ))
            )}
          </View>
        </>
      )}
    </ScrollView>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.metric}>
      <Text style={styles.metricLabel}>{label}</Text>
      <Text style={styles.metricValue} numberOfLines={1} adjustsFontSizeToFit>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bgPrimary },
  content: { padding: spacing.lg, gap: spacing.lg, paddingBottom: 36 },
  notice: {
    padding: spacing.md,
    borderRadius: radii.md,
    backgroundColor: 'rgba(124, 108, 255, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(124, 108, 255, 0.16)',
    gap: 4,
  },
  noticeTitle: { color: colors.info, fontSize: 12, fontWeight: '800', letterSpacing: 0.5 },
  noticeText: { color: colors.textSecondary, fontSize: 12, lineHeight: 17 },
  card: {
    padding: spacing.lg,
    borderRadius: radii.lg,
    backgroundColor: colors.bgSurface,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    gap: spacing.md,
  },
  cardTitle: { color: colors.textPrimary, fontSize: 16, fontWeight: '800' },
  secondary: { color: colors.textSecondary, fontSize: 12, lineHeight: 17 },
  primaryText: { color: colors.textPrimary, fontSize: 13, fontWeight: '700' },
  primaryButton: {
    minHeight: 44,
    paddingHorizontal: spacing.lg,
    paddingVertical: 12,
    borderRadius: radii.full,
    backgroundColor: colors.brandPrimary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryButtonText: { color: '#FFFFFF', fontSize: 13, fontWeight: '800' },
  sellButton: {
    minHeight: 44,
    paddingHorizontal: spacing.lg,
    paddingVertical: 12,
    borderRadius: radii.full,
    backgroundColor: colors.bearish,
    alignItems: 'center',
    justifyContent: 'center',
  },
  disabled: { opacity: 0.55 },
  accountPicker: { gap: spacing.sm },
  sectionTitle: { color: colors.textPrimary, fontSize: 17, fontWeight: '800', letterSpacing: -0.3 },
  accountRow: { gap: spacing.sm },
  accountChip: {
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: radii.full,
    backgroundColor: colors.bgSurface,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  accountChipActive: { backgroundColor: tints.brand, borderColor: colors.brandPrimary },
  accountChipText: { color: colors.textSecondary, fontSize: 12, fontWeight: '700' },
  accountChipTextActive: { color: '#FFFFFF' },
  metrics: { flexDirection: 'row', gap: spacing.sm },
  metric: {
    flex: 1,
    minWidth: 0,
    padding: spacing.md,
    borderRadius: radii.md,
    backgroundColor: colors.bgSurface,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    gap: 5,
  },
  metricLabel: { color: colors.textMuted, fontSize: 11, fontWeight: '800' },
  metricValue: { color: colors.textPrimary, fontSize: 14, fontWeight: '800', fontVariant: ['tabular-nums'] },
  input: {
    minHeight: 44,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    borderRadius: radii.md,
    backgroundColor: colors.bgElevated,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    color: colors.textPrimary,
    fontSize: 14,
  },
  inputRow: { flexDirection: 'row', gap: spacing.sm },
  halfInput: { flex: 1, minWidth: 0 },
  halfButton: { flex: 1 },
  listRow: {
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
    gap: 4,
  },
});
