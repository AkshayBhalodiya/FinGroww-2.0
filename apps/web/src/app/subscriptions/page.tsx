'use client';

import { useEffect, useState } from 'react';
import { SubscriptionPlanDto, UserSubscriptionDto, planTimeLeft } from '@atp/types';
import { colors } from '@atp/ui-tokens';
import { Card, ErrorState } from '../../components/ui/Primitives';
import { apiClient } from '../../lib/api';

export default function SubscriptionsPage() {
  const [plans, setPlans] = useState<SubscriptionPlanDto[]>([]);
  const [current, setCurrent] = useState<UserSubscriptionDto | null>(null);
  const [billing, setBilling] = useState<'MONTHLY' | 'ANNUAL'>('MONTHLY');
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
      const res = await apiClient.createCheckout(planCode, billing);
      setStatusMsg(`Checkout created (${res.data.checkoutId}) — activates after verified payment webhook.`);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  const left = current ? planTimeLeft(current.validUntil, current.billingPeriod) : null;
  const facts: Array<[string, string]> = !current ? [] : [
    ['Plan', plans.find((p) => p.code === current.planCode)?.name ?? current.planCode],
    ['Status', current.status === 'ACTIVE' ? 'Active' : current.status === 'CANCELLED' ? 'Cancelled' : 'Payment due'],
    // The free plan has no period to bill or run out.
    ...(current.planCode === 'FREE' ? [] : [['Billed', current.billingPeriod === 'ANNUAL' ? 'Yearly' : 'Monthly'] as [string, string]]),
    ...(left ? [
      ['Remaining', `${left.days}d ${left.hours}h`] as [string, string],
      ['Current period ends', new Date(current.validUntil!).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })] as [string, string],
    ] : []),
  ];

  return (
    <div style={{ display: 'grid', gap: 16 }}>
    {current && (
      <Card title="Your plan">
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 12 }}>
          {facts.map(([label, value]) => (
            <div key={label}>
              <div style={{ fontSize: '0.75rem', color: colors.textSecondary }}>{label}</div>
              <div style={{ fontWeight: 500 }}>{value}</div>
            </div>
          ))}
        </div>
        {left && (
          <div role="progressbar" aria-label="Part of the period used" aria-valuenow={left.usedPct} aria-valuemin={0} aria-valuemax={100} style={{ marginTop: 12, height: 6, borderRadius: 3, backgroundColor: colors.bgElevated }}>
            <div style={{ width: `${left.usedPct}%`, height: '100%', borderRadius: 3, backgroundColor: colors.brandPrimary }} />
          </div>
        )}
      </Card>
    )}
    <Card title="Subscription Plans" subtitle="Free, Premium and Pro tiers">
      {error && <ErrorState message={error} />}
      {statusMsg && <div style={{ color: colors.bullish, marginBottom: 12 }}>{statusMsg}</div>}
      <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
        {(['MONTHLY', 'ANNUAL'] as const).map((b) => (
          <button key={b} type="button" aria-pressed={billing === b} onClick={() => setBilling(b)} style={{ padding: '6px 14px', borderRadius: 8, cursor: 'pointer', border: `1px solid ${billing === b ? colors.brandPrimary : colors.borderSubtle}`, backgroundColor: 'transparent', color: 'var(--text-primary)' }}>
            {b === 'MONTHLY' ? 'Monthly' : 'Yearly'}
          </button>
        ))}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 16 }}>
        {plans.map((p) => (
          <div key={p.code} style={{ padding: 16, borderRadius: 10, backgroundColor: colors.bgElevated, border: `1px solid ${colors.borderSubtle}`, display: 'grid', gap: 10 }}>
            <div style={{ fontSize: '1.1rem', fontWeight: 500 }}>{p.name}</div>
            <div style={{ fontSize: '1.25rem', color: colors.brandPrimary }}>₹{billing === 'ANNUAL' ? `${p.annualInr}/yr` : `${p.monthlyInr}/mo`}</div>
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
    </div>
  );
}
