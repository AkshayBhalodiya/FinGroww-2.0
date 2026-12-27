import { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { SubscriptionPlanDto, UserSubscriptionDto } from '@atp/types';
import { colors } from '@atp/ui-tokens';
import { mobileApiClient } from '../src/lib/secure-api';
import { MobileErrorBanner, StatusBadge } from '../src/components/MobilePrimitives';
import { Button, Card, Muted, Notice, Screen, Strong, useAction, useSession } from '../src/components/ui';

export default function SubscriptionsScreen() {
  const signedIn = useSession();
  const { busy, error, message, run, setError } = useAction();
  const [plans, setPlans] = useState<SubscriptionPlanDto[]>([]);
  const [current, setCurrent] = useState<UserSubscriptionDto | null>(null);

  const load = useCallback(async () => {
    await mobileApiClient.listPlans().then((r) => setPlans(r.data)).catch((err) => setError((err as Error).message));
    await mobileApiClient.getMySubscription().then((r) => setCurrent(r.data)).catch(() => setCurrent(null));
  }, [setError]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  return (
    <Screen onRefresh={load}>
      {current && <Notice>Current plan: {current.planCode} ({current.status})</Notice>}
      {error && <MobileErrorBanner message={error} onRetry={load} />}
      {message && <Notice tone="success">{message}</Notice>}
      {plans.map((p) => (
        <Card key={p.code} title={p.name}>
          <Strong color={colors.brandPrimaryHover}>₹{p.monthlyInr}/month</Strong>
          {p.features.map((f) => <Muted key={f}>• {f}</Muted>)}
          {current?.planCode === p.code ? (
            <StatusBadge label="YOUR PLAN" tone="bullish" />
          ) : p.code !== 'FREE' ? (
            <Button
              label={`Select ${p.name}`}
              disabled={busy || !signedIn}
              onPress={() => void run(async () => {
                const r = (await mobileApiClient.createCheckout(p.code as 'PREMIUM' | 'PRO', 'MONTHLY')).data;
                return `Checkout created (${r.checkoutId}). The plan activates after the payment is verified.`;
              })}
            />
          ) : null}
        </Card>
      ))}
      {signedIn === false && <Muted>Sign in to select a plan.</Muted>}
    </Screen>
  );
}
