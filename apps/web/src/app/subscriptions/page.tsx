'use client';

import { useEffect, useState } from 'react';
import { SubscriptionPlanDto, UserSubscriptionDto } from '@atp/types';
import { colors } from '@atp/ui-tokens';
import { Card, ErrorState } from '../../components/ui/Primitives';
import { apiClient } from '../../lib/api';

export default function SubscriptionsPage() {
  const [plans, setPlans] = useState<SubscriptionPlanDto[]>([]);
  const [current, setCurrent] = useState<UserSubscriptionDto | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiClient
      .listPlans()
      .then((res) => setPlans(res.data))
      .catch((err) => setError((err as Error).message));
    apiClient
      .getMySubscription()
      .then((res) => setCurrent(res.data))
      .catch(() => setCurrent(null));
  }, []);

  async function onUpgrade(planCode: 'PREMIUM' | 'PRO') {
    setError(null);
    try {
      const res = await apiClient.createCheckout(planCode, 'MONTHLY');
      setStatusMsg(`Checkout created (${res.data.checkoutId}) — activates after verified payment webhook.`);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <Card
      title="Subscription Plans"
      subtitle={current ? `Current plan: ${current.planCode} (${current.status})` : 'Transparent Free, Premium, and Pro tiers'}
    >
      {error && <ErrorState message={error} />}
      {statusMsg && <div style={{ color: colors.bullish, marginBottom: 12 }}>{statusMsg}</div>}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 16 }}>
        {plans.map((p) => (
          <div key={p.code} style={{ padding: 16, borderRadius: 10, backgroundColor: colors.bgElevated, border: `1px solid ${colors.borderSubtle}`, display: 'grid', gap: 10 }}>
            <div style={{ fontSize: '1.1rem', fontWeight: 700 }}>{p.name}</div>
            <div style={{ fontSize: '1.25rem', color: colors.brandPrimary }}>₹{p.monthlyInr}/mo</div>
            <ul style={{ margin: 0, paddingLeft: 18, fontSize: '0.85rem', color: colors.textSecondary }}>
              {p.features.map((f, i) => (
                <li key={i}>{f}</li>
              ))}
            </ul>
            {p.code !== 'FREE' && (
              <button onClick={() => onUpgrade(p.code as 'PREMIUM' | 'PRO')} style={{ padding: '8px 12px', borderRadius: 6, border: 'none', backgroundColor: colors.brandPrimary, color: '#fff', fontWeight: 600, cursor: 'pointer' }}>
                Select {p.name}
              </button>
            )}
          </div>
        ))}
      </div>
    </Card>
  );
}
