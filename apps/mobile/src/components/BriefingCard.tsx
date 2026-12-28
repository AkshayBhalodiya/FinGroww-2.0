import { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { BriefingDto } from '@atp/types';
import { mobileApiClient } from '../lib/secure-api';
import { Card, Muted, Strong } from './ui';

/** Hidden when signed out or when the summary cannot be loaded. */
export function BriefingCard() {
  const [data, setData] = useState<BriefingDto | null>(null);
  useFocusEffect(
    useCallback(() => {
      let current = true;
      mobileApiClient
        .getBriefing()
        .then((r) => current && setData(r.data))
        .catch(() => current && setData(null));
      return () => {
        current = false;
      };
    }, []),
  );
  if (!data) return null;
  return (
    <Card title="Today's summary" subtitle={`${data.date} · ${data.mood}`}>
      <Strong>Top setups</Strong>
      {data.setups.length === 0 ? (
        <Muted>No live scanner setups yet.</Muted>
      ) : (
        data.setups.map((s) => (
          <Muted key={`${s.symbol}-${s.direction}`}>
            {s.symbol} {s.direction} {s.score}/100 · entry {s.entryMin}–{s.entryMax} · SL {s.stopLoss}
          </Muted>
        ))
      )}
      <Strong>Open paper positions</Strong>
      {data.positions.length === 0 ? (
        <Muted>None.</Muted>
      ) : (
        data.positions.map((p, i) => (
          <Muted key={`${p.symbol}-${i}`}>
            {p.symbol} · qty {p.quantity} @ ₹{p.averagePrice}
          </Muted>
        ))
      )}
      <Muted>Active price alerts: {data.activeAlerts}</Muted>
    </Card>
  );
}
