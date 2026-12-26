'use client';

import { useEffect, useState } from 'react';
import { IpoDto } from '@atp/types';
import { colors } from '@atp/ui-tokens';
import { Card, ErrorState, LoadingState } from '../../components/ui/Primitives';
import { BarList } from '../../components/ui/Charts';
import { apiClient } from '../../lib/api';

const badge: Record<IpoDto['status'], string> = { OPEN: colors.bullish, UPCOMING: colors.warning, CLOSED: colors.textSecondary };

export default function IpoPage() {
  const [ipos, setIpos] = useState<IpoDto[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    apiClient.listIpos().then((r) => setIpos(r.data)).catch((e) => setError((e as Error).message));
  }, []);

  return (
    <Card title="Initial Public Offerings" subtitle="Sample IPO calendar (CURATED_MVP_FEED); verify dates and price bands with the exchange before applying">
      {error && <ErrorState message={error} />}
      {!ipos && !error && <LoadingState label="Loading IPOs..." />}
      {ipos && ipos.some((i) => i.subscriptionTimes !== undefined) && (
        <div style={{ marginBottom: 18 }}>
          <div style={{ fontSize: '0.82rem', fontWeight: 700, color: colors.textSecondary, marginBottom: 10 }}>Subscription (times)</div>
          <BarList format={(v) => v.toFixed(1) + 'x'} rows={ipos.filter((i) => i.subscriptionTimes !== undefined).map((i) => ({ label: i.symbol, value: i.subscriptionTimes as number, sub: i.status }))} />
        </div>
      )}
      <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))' }}>
        {ipos?.map((i) => (
          <div key={i.id} style={{ padding: 14, borderRadius: 12, backgroundColor: colors.bgElevated, border: `1px solid ${colors.borderSubtle}` }}>
            <div style={{ color: badge[i.status], fontWeight: 700, fontSize: '0.8rem' }}>● {i.status === 'OPEN' ? 'Open now' : i.status === 'UPCOMING' ? 'Upcoming' : 'Closed'} · {i.segment}</div>
            <div style={{ fontWeight: 700, margin: '6px 0' }}>{i.company}</div>
            <div style={{ color: colors.textSecondary, fontSize: '0.8rem' }}>Bidding dates</div>
            <div style={{ fontWeight: 600 }}>{i.openDate} → {i.closeDate}</div>
            <div className="tabular-nums" style={{ fontSize: '0.84rem', marginTop: 8, display: 'grid', gap: 2 }}>
              <span>Price band: ₹{i.priceBandLow}–{i.priceBandHigh}</span>
              <span>Lot: {i.lotSize} · Min ₹{i.minInvestment.toLocaleString('en-IN')}</span>
              <span>Issue size: ₹{i.issueSizeCr} Cr</span>
              <span>Listing: {i.listingDate}</span>
              {i.subscriptionTimes !== undefined && <span>Subscribed: {i.subscriptionTimes}x</span>}
            </div>
          </div>
        ))}
      </div>
    </Card>
  );
}
