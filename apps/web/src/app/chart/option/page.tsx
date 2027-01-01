'use client';

import React, { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { CandleInterval, OptionChartDto, PAPER_INDICES, paperSymbolLabel, parseOptionSymbol } from '@atp/types';
import { Card } from '../../../components/ui/Primitives';
import { CandlestickChart } from '../../../components/ui/CandlestickChart';
import { ContractOverview } from '../../../components/ContractOverview';
import { ContractTicket, chip } from '../../../components/ContractTicket';
import { apiClient } from '../../../lib/api';

const NO_CANDLES: OptionChartDto['candles'] = [];
const INTERVALS = [CandleInterval.M1, CandleInterval.M3, CandleInterval.M5, CandleInterval.M15];

function OptionChart() {
  const contract = (useSearchParams().get('contract') ?? '').toUpperCase();
  const [interval, setChartInterval] = useState<CandleInterval>(CandleInterval.M5);
  const [chart, setChart] = useState<OptionChartDto | null>(null);
  const [note, setNote] = useState('Loading prices...');

  const parts = parseOptionSymbol(contract);
  const tradable = parts && (PAPER_INDICES as readonly string[]).includes(parts.underlying) ? parts.underlying : null;
  const [lotSize, setLotSize] = useState<number | null>(null);
  const [product, setProduct] = useState<'NRML' | 'MIS'>('NRML');

  useEffect(() => {
    apiClient.getPreferences().then((r) => setProduct(r.data.defaultProduct)).catch(() => {});
  }, []);

  useEffect(() => {
    let alive = true;
    setLotSize(null);
    if (tradable) apiClient.getPaperContracts(tradable).then((r) => alive && setLotSize(r.data.lotSize)).catch(() => {});
    return () => { alive = false; };
  }, [tradable]);

  useEffect(() => {
    let cancelled = false;
    setChart(null);
    setNote('Loading prices...');
    const load = () =>
      apiClient
        .getOptionChart(contract, interval)
        .then((res) => {
          if (cancelled) return;
          if (res.data) setChart(res.data);
          else setNote('NSE returned no prices for this contract. It may have expired or not traded.');
        })
        .catch((err) => {
          if (!cancelled) setNote((err as Error).message);
        });
    load();
    const timer = setInterval(load, 15_000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [contract, interval]);

  // Bars left from the previous interval would fix the view to their count.
  const candles = chart?.candles[0]?.interval === interval && chart.symbol === contract ? chart.candles : NO_CANDLES;

  const last = chart?.candles[chart.candles.length - 1];
  const change = last && chart?.previousClose ? ((last.close - chart.previousClose) / chart.previousClose) * 100 : null;
  const day = last ? new Date(last.openTime).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short' }) : '';

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 18 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div style={{ display: 'grid', gap: 4 }}>
          <Link href={parts ? `/options?symbol=${parts.underlying}` : '/options'} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: '#60a5fa', textDecoration: 'none', fontSize: '0.84rem', fontWeight: 600 }}>
            <ArrowLeft size={14} />
            Option chain
          </Link>
          <h1 style={{ margin: 0, fontSize: '1.4rem' }}>{paperSymbolLabel(contract)}</h1>
        </div>
        {last && (
          <div className="tabular-nums" style={{ textAlign: 'right' }}>
            <div style={{ fontSize: '1.35rem', fontWeight: 800 }}>₹{last.close.toLocaleString('en-IN')}</div>
            {change !== null && (
              <div style={{ fontSize: '0.82rem', fontWeight: 600, color: change >= 0 ? 'var(--bullish)' : 'var(--bearish)' }}>
                {change >= 0 ? '+' : ''}{change.toFixed(2)}% from previous close
              </div>
            )}
          </div>
        )}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: tradable ? 'minmax(0, 1fr) 320px' : 'minmax(0, 1fr)', gap: 16, alignItems: 'start' }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 16 }}>
      <Card title="Premium" subtitle={chart && last ? `${day} · ${chart.candles.length} bars · NSE sampled prices, no volume` : note}>
        <div style={{ display: 'flex', gap: 6, marginBottom: 12 }} role="group" aria-label="Candle interval">
          {INTERVALS.map((tf) => (
            <button
              key={tf}
              type="button"
              aria-pressed={interval === tf}
              onClick={() => setChartInterval(tf)}
              style={{
                padding: '6px 12px',
                borderRadius: 6,
                border: `1px solid ${interval === tf ? 'var(--border-strong)' : 'var(--border-subtle)'}`,
                backgroundColor: interval === tf ? 'var(--bg-elevated)' : 'transparent',
                color: interval === tf ? 'var(--text-primary)' : 'var(--text-secondary)',
                fontSize: '0.8rem',
                fontWeight: 500,
              }}
            >
              {tf}
            </button>
          ))}
        </div>
        {/* Mounted before the prices arrive: a chart created with them fits the view before it knows its own width. */}
        <CandlestickChart candles={candles} symbol={contract} viewKey={`${contract}-${interval}`} height={460} />
      </Card>
        {parts && <ContractOverview contract={parts} candles={chart?.candles ?? []} previousClose={chart?.previousClose ?? null} lotSize={lotSize} />}
      </div>
        {tradable && parts && (
          <div style={{ display: 'grid', gap: 10 }}>
            <div style={{ display: 'flex', gap: 8 }} role="group" aria-label="Product">
              {(['NRML', 'MIS'] as const).map((p) => (
                <button key={p} type="button" aria-pressed={product === p} onClick={() => setProduct(p)} style={chip(product === p)}>
                  {p === 'NRML' ? 'Carry forward' : 'Intraday (MIS)'}
                </button>
              ))}
            </div>
            {lotSize && <ContractTicket key={contract} contract={{ symbol: contract, ...parts, lotSize }} product={product} />}
          </div>
        )}
      </div>
    </div>
  );
}

export default function OptionChartPage() {
  return (
    <Suspense>
      <OptionChart />
    </Suspense>
  );
}
