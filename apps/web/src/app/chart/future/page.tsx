'use client';

import React, { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { daysToExpiry, PAPER_INDICES, paperSymbolLabel, parseFutureSymbol } from '@atp/types';
import { Card } from '../../../components/ui/Primitives';
import { ContractTicket, chip, fmt2, shortDate } from '../../../components/ContractTicket';
import { apiClient } from '../../../lib/api';

function FutureDetails() {
  const contract = (useSearchParams().get('contract') ?? '').toUpperCase();
  const parts = parseFutureSymbol(contract);
  const underlying = parts && (PAPER_INDICES as readonly string[]).includes(parts.underlying) ? parts.underlying : null;

  const [price, setPrice] = useState<number | null>(null);
  const [index, setIndex] = useState<{ spot: number; lotSize: number } | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [product, setProduct] = useState<'NRML' | 'MIS'>('NRML');

  useEffect(() => {
    apiClient.getPreferences().then((r) => setProduct(r.data.defaultProduct)).catch(() => {});
  }, []);

  useEffect(() => {
    if (!underlying) return;
    let alive = true;
    setPrice(null);
    setIndex(null);
    setNote(null);
    const load = () =>
      Promise.all([apiClient.getPaperQuote(contract), apiClient.getPaperContracts(underlying)])
        .then(([quote, set]) => {
          if (!alive) return;
          setPrice(quote.data.price);
          setIndex({ spot: set.data.spot, lotSize: set.data.lotSize });
          setNote(null);
        })
        .catch((err) => alive && setNote((err as Error).message));
    void load();
    const timer = setInterval(() => void load(), 5000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [contract, underlying]);

  if (!parts || !underlying) {
    return <div style={{ color: 'var(--text-secondary)' }}>This is not an index futures contract.</div>;
  }

  const premium = price !== null && index ? price - index.spot : null;
  const rows: Array<[string, string]> = [
    ['Estimated price', price === null ? '—' : `₹${fmt2(price)}`],
    [`${underlying} index`, index ? fmt2(index.spot) : '—'],
    ['Premium over the index', premium === null || !index ? '—' : `${premium >= 0 ? '+' : ''}${fmt2(premium)} (${((premium / index.spot) * 100).toFixed(2)}%)`],
    ['Expiry', shortDate(parts.expiry)],
    ['Days left', String(daysToExpiry(parts.expiry, new Date()))],
    ['Lot size', index ? String(index.lotSize) : '—'],
    ['Value of one lot', price !== null && index ? `₹${fmt2(price * index.lotSize)}` : '—'],
  ];

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 18 }}>
      <div style={{ display: 'grid', gap: 4 }}>
        <Link href="/markets" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: '#60a5fa', textDecoration: 'none', fontSize: '0.84rem', fontWeight: 600 }}>
          <ArrowLeft size={14} />
          Markets
        </Link>
        <h1 style={{ margin: 0, fontSize: '1.4rem' }}>{paperSymbolLabel(contract)}</h1>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 320px', gap: 16, alignItems: 'start' }}>
        <Card title="Contract" subtitle="There is no futures price feed: the price is worked out from the index and the days left.">
          <div className="tabular-nums" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 16 }}>
            {rows.map(([label, value]) => (
              <div key={label} style={{ display: 'grid', gap: 4 }}>
                <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{label}</span>
                <span style={{ fontSize: '1.05rem', fontWeight: 500 }}>{value}</span>
              </div>
            ))}
          </div>
          {note && <div style={{ marginTop: 12, fontSize: '0.8125rem', color: 'var(--text-secondary)' }}>{note}</div>}
          <div style={{ marginTop: 16 }}>
            <Link href={`/chart/${underlying}`} style={{ color: '#60a5fa', textDecoration: 'none', fontSize: '0.8125rem' }}>{underlying} index chart</Link>
          </div>
        </Card>
        <div style={{ display: 'grid', gap: 10 }}>
          <div style={{ display: 'flex', gap: 8 }} role="group" aria-label="Product">
            {(['NRML', 'MIS'] as const).map((p) => (
              <button key={p} type="button" aria-pressed={product === p} onClick={() => setProduct(p)} style={chip(product === p)}>
                {p === 'NRML' ? 'Carry forward' : 'Intraday (MIS)'}
              </button>
            ))}
          </div>
          {index && <ContractTicket key={contract} contract={{ symbol: contract, underlying, expiry: parts.expiry, type: 'FUT', lotSize: index.lotSize }} product={product} />}
        </div>
      </div>
    </div>
  );
}

export default function FutureDetailsPage() {
  return (
    <Suspense>
      <FutureDetails />
    </Suspense>
  );
}
