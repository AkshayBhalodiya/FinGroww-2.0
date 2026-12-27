import { useCallback, useState } from 'react';
import { useFocusEffect, useRouter } from 'expo-router';
import { TradeItem, TradeStatus } from '@atp/types';
import { colors } from '@atp/ui-tokens';
import { mobileApiClient } from '../src/lib/secure-api';
import { BarList, SplitBar } from '../src/components/MobileCharts';
import { MobileEmptyState, MobileErrorBanner, MobileLoader } from '../src/components/MobilePrimitives';
import { Button, Card, Field, Muted, Notice, Screen, Sheet, SignInGate, Strong, inr, pnlColor, signedInr, useAction, useSession } from '../src/components/ui';

export default function MyTradesScreen() {
  const router = useRouter();
  const signedIn = useSession();
  const { busy, error, message, run, setError } = useAction();
  const [trades, setTrades] = useState<TradeItem[] | null>(null);
  const [closing, setClosing] = useState<TradeItem | null>(null);
  const [exitPrice, setExitPrice] = useState('');

  const load = useCallback(async () => {
    try {
      setTrades((await mobileApiClient.listTrades()).data);
    } catch (err) {
      setTrades([]);
      setError((err as Error).message);
    }
  }, [setError]);

  useFocusEffect(
    useCallback(() => {
      if (signedIn) void load();
    }, [signedIn, load]),
  );

  function close() {
    const trade = closing;
    const price = Number(exitPrice);
    if (!trade || !(price > 0)) return;
    setClosing(null);
    void run(async () => {
      await mobileApiClient.closeTrade(trade.id, { exitPrice: price, exitReason: 'Manual close' });
      await load();
      return `Closed ${trade.symbol}.`;
    });
  }

  const closed = trades?.filter((t) => t.realizedPnl !== undefined) ?? [];
  const count = (s: TradeStatus) => trades?.filter((t) => t.status === s).length ?? 0;

  return (
    <Screen onRefresh={signedIn ? load : undefined}>
      <SignInGate signedIn={signedIn} what="your trades">
        {error && <MobileErrorBanner message={error} onRetry={load} />}
        {message && <Notice tone="success">{message}</Notice>}
        {trades === null ? (
          <MobileLoader label="Loading your trades..." />
        ) : trades.length === 0 ? (
          <Card>
            <MobileEmptyState title="No trades yet" description="Apply a setup from the AI trade desk." />
            <Button label="Open trade desk" onPress={() => router.push('/trade-desk')} />
          </Card>
        ) : (
          <>
            <Card title="Trades by status">
              <SplitBar
                parts={[
                  { label: 'Active', value: count(TradeStatus.ACTIVE), color: colors.info },
                  { label: 'Pending', value: count(TradeStatus.PENDING), color: colors.warning },
                  { label: 'Closed', value: count(TradeStatus.CLOSED), color: colors.textMuted },
                ]}
              />
              {closed.length > 0 && (
                <>
                  <Muted>Realized P&L per trade</Muted>
                  <BarList diverging format={(v) => signedInr(Math.round(v))} rows={closed.map((t) => ({ label: t.symbol, value: t.realizedPnl as number, sub: t.direction }))} />
                </>
              )}
            </Card>
            {trades.map((t) => (
              <Card key={t.id} title={t.symbol} subtitle={`${t.direction} · ${t.mode} · ${t.status}`}>
                <Muted>Entry {inr(t.plannedEntry)} · Stop {inr(t.stopLoss)} · Qty {t.quantity}{t.targets.length ? ` · Targets ${t.targets.join(' / ')}` : ''}</Muted>
                {t.realizedPnl !== undefined && <Strong color={pnlColor(t.realizedPnl)}>Realized {signedInr(t.realizedPnl)}</Strong>}
                {t.status === TradeStatus.ACTIVE && (
                  <Button
                    small label="Close trade" disabled={busy}
                    onPress={() => {
                      setExitPrice(String(t.plannedEntry));
                      setClosing(t);
                    }}
                  />
                )}
              </Card>
            ))}
          </>
        )}
      </SignInGate>
      <Sheet visible={closing !== null} title={`Close ${closing?.symbol ?? ''}`} onClose={() => setClosing(null)}>
        <Field label="Exit price ₹" value={exitPrice} onChangeText={setExitPrice} keyboardType="decimal-pad" />
        <Button label="Close trade" disabled={!(Number(exitPrice) > 0)} onPress={close} />
        <Button variant="secondary" label="Cancel" onPress={() => setClosing(null)} />
      </Sheet>
    </Screen>
  );
}
