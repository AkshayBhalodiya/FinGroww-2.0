'use client';

import { useEffect, useState } from 'react';
import { contractStats, dayRange, OptionLegQuote, OptionSymbolParts } from '@atp/types';
import { Card } from './ui/Primitives';
import { apiClient } from '../lib/api';
import { fmt2, shortDate } from './ContractTicket';

const count = (n: number) => n.toLocaleString('en-IN', { notation: 'compact', maximumFractionDigits: 2 });

/** Open interest, Greeks and the day's figures of one option, from the exchange chain. */
export function ContractOverview({ contract, candles, previousClose, lotSize }: { contract: OptionSymbolParts; candles: Array<{ high: number; low: number }>; previousClose: number | null; lotSize: number | null }) {
  const [stats, setStats] = useState<{ spot: number; leg: OptionLegQuote } | null>(null);
  const [loaded, setLoaded] = useState(false);
  const { underlying, expiry, strike, type } = contract;

  useEffect(() => {
    let alive = true;
    setStats(null);
    setLoaded(false);
    const load = () =>
      apiClient
        .getOptionChain(underlying, expiry, 20)
        .then((r) => alive && setStats(contractStats(r.data, { underlying, expiry, strike, type })))
        .catch(() => alive && setStats(null))
        .finally(() => alive && setLoaded(true));
    void load();
    const timer = setInterval(() => void load(), 15_000);
    return () => { alive = false; clearInterval(timer); };
  }, [underlying, expiry, strike, type]);

  const range = dayRange(candles);
  const leg = stats?.leg;
  const money = (n: number | null | undefined) => (n ? `₹${fmt2(n)}` : '—');
  const rows: Array<[string, string]> = [
    ['Spot price', money(stats?.spot)],
    ['Strike price', fmt2(strike)],
    ['Open interest', leg ? count(leg.oi) : '—'],
    ['OI change today', leg ? `${leg.changeInOi > 0 ? '+' : ''}${count(leg.changeInOi)}` : '—'],
    ['Volume', leg ? count(leg.volume) : '—'],
    ['Implied volatility', leg?.iv ? `${leg.iv.toFixed(2)}%` : '—'],
    ['Delta', leg ? leg.greeks.delta.toFixed(4) : '—'],
    ['Gamma', leg ? leg.greeks.gamma.toFixed(5) : '—'],
    ['Theta', leg ? leg.greeks.theta.toFixed(2) : '—'],
    ['Vega', leg ? leg.greeks.vega.toFixed(2) : '—'],
    ['Bid / ask', leg?.bid && leg.ask ? `₹${fmt2(leg.bid)} / ₹${fmt2(leg.ask)}` : '—'],
    ['Day high / low', range ? `₹${fmt2(range.high)} / ₹${fmt2(range.low)}` : '—'],
    ['Previous close', money(previousClose)],
    ['Lot size', lotSize ? String(lotSize) : '—'],
    ['Expiry', shortDate(expiry)],
  ];

  return (
    <Card title="Contract overview and Greeks" subtitle={!loaded ? 'Loading' : stats ? 'From the exchange option chain; Greeks are calculated' : 'The exchange chain has no quote for this contract now'}>
      <dl className="tabular-nums" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 12, margin: 0, fontSize: '0.8125rem' }}>
        {rows.map(([label, value]) => (
          <div key={label}>
            <dt style={{ color: 'var(--text-secondary)', fontSize: '0.75rem' }}>{label}</dt>
            <dd style={{ margin: 0, fontWeight: 500 }}>{value}</dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}
