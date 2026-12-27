import { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { AdvancedAlertRuleItem, AlertConditionType, AlertRuleItem, NotificationItem } from '@atp/types';
import { mobileApiClient } from '../src/lib/secure-api';
import { MobileEmptyState, MobileErrorBanner } from '../src/components/MobilePrimitives';
import { Button, Card, Choices, Field, ListRow, Notice, Row2, Screen, SignInGate, dateTime, useAction, useSession } from '../src/components/ui';

type Tab = 'PRICE' | 'ADVANCED' | 'INBOX';

export default function AlertsScreen() {
  const signedIn = useSession();
  const { busy, error, message, run, setError } = useAction();
  const [tab, setTab] = useState<Tab>('PRICE');
  const [alerts, setAlerts] = useState<AlertRuleItem[]>([]);
  const [advanced, setAdvanced] = useState<AdvancedAlertRuleItem[]>([]);
  const [inbox, setInbox] = useState<NotificationItem[]>([]);
  const [symbol, setSymbol] = useState('RELIANCE');
  const [condition, setCondition] = useState<AlertConditionType>(AlertConditionType.PRICE_ABOVE);
  const [target, setTarget] = useState('');
  const [advSymbol, setAdvSymbol] = useState('NIFTY');
  const [above, setAbove] = useState('25000');
  const [below, setBelow] = useState('24000');
  const [logic, setLogic] = useState<'AND' | 'OR'>('OR');
  const [cooldown, setCooldown] = useState('60');

  const load = useCallback(async () => {
    try {
      const [a, adv, n] = await Promise.all([
        mobileApiClient.listAlerts(),
        mobileApiClient.listAdvancedAlerts(),
        mobileApiClient.listNotifications(),
      ]);
      setAlerts(a.data);
      setAdvanced(adv.data);
      setInbox(n.data);
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    }
  }, [setError]);

  useFocusEffect(
    useCallback(() => {
      if (signedIn) void load();
    }, [signedIn, load]),
  );

  function remove(id: string) {
    void run(async () => {
      await mobileApiClient.deleteAlert(id);
      await load();
    });
  }

  function createPrice() {
    const value = Number(target);
    if (!symbol.trim() || !(value > 0)) return setError('Enter a symbol and a target price.');
    void run(async () => {
      await mobileApiClient.createAlert({ symbol: symbol.trim().toUpperCase(), conditionType: condition, targetValue: value });
      setTarget('');
      await load();
      return 'Alert armed.';
    });
  }

  function createAdvanced() {
    const hi = Number(above);
    const lo = Number(below);
    if (!advSymbol.trim() || !(hi > 0) || !(lo > 0)) return setError('Enter a symbol and both price levels.');
    void run(async () => {
      await mobileApiClient.createAdvancedAlert({
        symbol: advSymbol.trim().toUpperCase(),
        logic,
        cooldownMinutes: Number(cooldown) || 0,
        conditions: [
          { conditionType: 'PRICE_ABOVE', targetValue: hi },
          { conditionType: 'PRICE_BELOW', targetValue: lo },
        ],
      });
      await load();
      return 'Advanced alert armed.';
    });
  }

  const unread = inbox.filter((n) => !n.read).length;

  return (
    <Screen onRefresh={signedIn ? load : undefined}>
      <SignInGate signedIn={signedIn} what="alerts">
        <Choices<Tab>
          value={tab}
          onChange={setTab}
          options={[
            { value: 'PRICE', label: 'Price alerts' },
            { value: 'ADVANCED', label: 'Advanced' },
            { value: 'INBOX', label: unread ? `Inbox (${unread})` : 'Inbox' },
          ]}
        />
        {error && <MobileErrorBanner message={error} />}
        {message && <Notice tone="success">{message}</Notice>}

        {tab === 'PRICE' && (
          <>
            <Card title="New price alert">
              <Field label="Symbol" value={symbol} onChangeText={setSymbol} autoCapitalize="characters" autoCorrect={false} />
              <Choices<AlertConditionType>
                value={condition}
                onChange={setCondition}
                options={[{ value: AlertConditionType.PRICE_ABOVE, label: 'Price above' }, { value: AlertConditionType.PRICE_BELOW, label: 'Price below' }]}
              />
              <Field label="Target ₹" value={target} onChangeText={setTarget} keyboardType="decimal-pad" />
              <Button label="Arm alert" disabled={busy} onPress={createPrice} />
            </Card>
            {alerts.length === 0 ? (
              <MobileEmptyState title="No price alerts" description="Alerts you arm appear here." />
            ) : (
              <Card title="Your price alerts">
                {alerts.map((a) => (
                  <ListRow
                    key={a.id}
                    title={a.symbol}
                    subtitle={`${a.conditionType === AlertConditionType.PRICE_ABOVE ? 'Above' : a.conditionType === AlertConditionType.PRICE_BELOW ? 'Below' : 'Moves %'} ${a.targetValue}${a.isActive ? '' : ' · triggered'}`}
                    right={<Button small variant="secondary" label="Delete" disabled={busy} onPress={() => remove(a.id)} />}
                  />
                ))}
              </Card>
            )}
          </>
        )}

        {tab === 'ADVANCED' && (
          <>
            <Card title="New advanced alert" subtitle="Two levels joined with AND / OR, with a cooldown so you are not spammed.">
              <Field label="Symbol" value={advSymbol} onChangeText={setAdvSymbol} autoCapitalize="characters" autoCorrect={false} />
              <Row2>
                <Field label="Above ₹" value={above} onChangeText={setAbove} keyboardType="decimal-pad" />
                <Field label="Below ₹" value={below} onChangeText={setBelow} keyboardType="decimal-pad" />
              </Row2>
              <Choices<'AND' | 'OR'> label="Join with" value={logic} onChange={setLogic} options={[{ value: 'OR', label: 'OR' }, { value: 'AND', label: 'AND' }]} />
              <Field label="Cooldown (minutes)" value={cooldown} onChangeText={setCooldown} keyboardType="number-pad" />
              <Button label="Arm advanced alert" disabled={busy} onPress={createAdvanced} />
            </Card>
            {advanced.length > 0 && (
              <Card title="Your advanced alerts">
                {advanced.map((a) => (
                  <ListRow
                    key={a.id}
                    title={a.symbol}
                    subtitle={`${a.conditions.map((c) => `${c.conditionType === 'PRICE_ABOVE' ? 'above' : 'below'} ${c.targetValue}`).join(` ${a.logic} `)} · cooldown ${a.cooldownMinutes}m`}
                    right={<Button small variant="secondary" label="Delete" disabled={busy} onPress={() => remove(a.id)} />}
                  />
                ))}
              </Card>
            )}
          </>
        )}

        {tab === 'INBOX' &&
          (inbox.length === 0 ? (
            <MobileEmptyState title="Inbox is empty" description="Triggered alerts and account messages land here." />
          ) : (
            <Card title="Notifications">
              {inbox.map((n) => (
                <ListRow
                  key={n.id}
                  title={n.read ? n.title : `● ${n.title}`}
                  subtitle={`${n.message} · ${dateTime(n.createdAt)}`}
                  right={
                    n.read ? undefined : (
                      <Button small variant="secondary" label="Read" disabled={busy} onPress={() => void run(async () => {
                        await mobileApiClient.markNotificationRead(n.id);
                        await load();
                      })} />
                    )
                  }
                />
              ))}
            </Card>
          ))}
        <Notice tone="info">
          Alerts are checked on the server. Triggered ones also appear as a banner while the app is open.
        </Notice>
      </SignInGate>
    </Screen>
  );
}
