'use client';

import { useEffect, useState } from 'react';
import { OptionChainSnapshotDto } from '@atp/types';
import { colors } from '@atp/ui-tokens';
import { Card, ErrorState, LoadingState } from '../../components/ui/Primitives';
import { OiChart } from '../../components/ui/Charts';
import { apiClient } from '../../lib/api';
import { StrategyBuilder } from '../../components/StrategyBuilder';

export default function OptionsPage() {
  const [underlying, setUnderlying] = useState('NIFTY');
  const [chain, setChain] = useState<OptionChainSnapshotDto | null>(null);
  const [expiries, setExpiries] = useState<string[]>([]);
  const [expiry, setExpiry] = useState<string | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setExpiry(undefined);
    apiClient
      .getOptionContracts(underlying)
      .then((res) => {
        setExpiries(res.data.expiries);
        setExpiry(res.data.expiries[0]);
      })
      .catch((err) => setError((err as Error).message));
  }, [underlying]);

  useEffect(() => {
    if (!expiry) return;
    let alive = true;
    setError(null);
    const load = () =>
      apiClient
        .getOptionChain(underlying, expiry)
        .then((res) => {
          if (alive) setChain(res.data);
        })
        .catch((err) => {
          if (alive) setError((err as Error).message);
        });
    void load();
    const timer = setInterval(() => void load(), 3_000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [underlying, expiry]);

  return (
    <div style={{ display: 'grid', gap: 20 }}>
      <Card
        title="Options Chain & Greeks"
        subtitle={chain ? `${chain.underlying} Spot: ${chain.spotPrice} • PCR: ${chain.pcr} • Max Pain: ${chain.maxPain} • ${chain.freshness} • ${chain.source}` : 'Loading option chain...'}
      >
        <div style={{ display: 'flex', gap: 8, marginBottom: 14 }}>
          {['NIFTY', 'BANKNIFTY'].map((sym) => (
            <button
              key={sym}
              onClick={() => setUnderlying(sym)}
              style={{
                padding: '6px 14px',
                borderRadius: 6,
                border: 'none',
                backgroundColor: underlying === sym ? colors.brandPrimary : colors.bgElevated,
                color: '#fff',
                cursor: 'pointer',
              }}
            >
              {sym}
            </button>
          ))}
          <select
            value={expiry ?? ''}
            onChange={(e) => setExpiry(e.target.value)}
            style={{ padding: '6px 10px', borderRadius: 6, backgroundColor: colors.bgElevated, color: colors.textPrimary, border: `1px solid ${colors.borderSubtle}` }}
          >
            {expiries.map((x) => (
              <option key={x} value={x}>Expiry {x}</option>
            ))}
          </select>
          
        </div>
        {chain && chain.source !== 'NSE_LIVE_OPTION_CHAIN' && (
          <div style={{ marginBottom: 12, padding: '10px 12px', borderRadius: 8, border: '1px solid var(--warning)', color: 'var(--warning)', fontSize: '0.875rem' }}>
            These option prices, OI and Greeks are calculated by this app from the index level. They are not market prices and will differ
            from your broker. Do not trade on them.
          </div>
        )}
        {chain?.source === 'NSE_LIVE_OPTION_CHAIN' && (
          <div style={{ marginBottom: 12, padding: '8px 12px', borderRadius: 8, border: '1px solid var(--border-subtle)', backgroundColor: 'var(--bg-elevated)', color: 'var(--bullish)', fontSize: '0.8125rem', display: 'flex', alignItems: 'center', gap: 8 }}>
            <span className="live-dot" />
            <span>NSE Live Option Chain · Spot, Premiums &amp; OI auto-updating every 3s</span>
          </div>
        )}
        {chain?.source === 'CURATED_MVP_FEED' && (
          <div style={{ padding: 12, borderRadius: 10, backgroundColor: 'rgba(251, 191, 36, 0.12)', border: `1px solid ${colors.warning}`, color: colors.textSecondary, marginBottom: 14 }}>
            This option chain is a curated sample, not live exchange quotes.
          </div>
        )}
        {chain && (
          <div style={{ marginBottom: 18 }}>
            <OiChart
              rows={chain.strikes.map((r) => ({ strike: r.strike, ceOi: r.ce?.oi ?? 0, peOi: r.pe?.oi ?? 0 }))}
              spot={chain.spotPrice}
              maxPain={chain.maxPain}
            />
          </div>
        )}
        {chain?.analytics && (
          <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', marginBottom: 16 }}>
            <div style={{ padding: 12, borderRadius: 10, backgroundColor: colors.bgElevated }}>
              <div style={{ color: colors.bullish, fontWeight: 500 }}>Support</div>
              <div>Support 1: <strong>{chain.analytics.support[0]}</strong></div>
              <div>Support 2: <strong>{chain.analytics.support[1]}</strong></div>
            </div>
            <div style={{ padding: 12, borderRadius: 10, backgroundColor: colors.bgElevated }}>
              <div style={{ color: colors.bearish, fontWeight: 500 }}>Resistance</div>
              <div>Resistance 1: <strong>{chain.analytics.resistance[0]}</strong></div>
              <div>Resistance 2: <strong>{chain.analytics.resistance[1]}</strong></div>
            </div>
            <div style={{ padding: 12, borderRadius: 10, backgroundColor: colors.bgElevated }}>
              <div style={{ fontWeight: 500 }}>Max Pain</div>
              <div style={{ fontSize: '1.4rem', fontWeight: 500 }}>{chain.maxPain}</div>
              <div style={{ color: colors.textSecondary, fontSize: '0.8rem' }}>PCR {chain.pcr}</div>
            </div>
          </div>
        )}
        {chain?.analytics && (
          <div style={{ marginBottom: 16 }}>
            <div style={{ fontWeight: 500, marginBottom: 6 }}>Most active OI</div>
            <div style={{ display: 'grid', gap: 6 }}>
              {chain.analytics.mostActiveOi.map((r) => (
                <div key={r.strike} className="tabular-nums" style={{ display: 'grid', gridTemplateColumns: '1fr 80px 1fr', gap: 8, padding: 8, borderRadius: 8, backgroundColor: colors.bgElevated, fontSize: '0.84rem' }}>
                  <span>CE {r.ceOi.toLocaleString('en-IN')} <span style={{ color: r.ceChangeOiPercent >= 0 ? colors.bullish : colors.bearish }}>({r.ceChangeOiPercent >= 0 ? '+' : ''}{r.ceChangeOiPercent}%)</span></span>
                  <strong style={{ textAlign: 'center' }}>{r.strike}</strong>
                  <span style={{ textAlign: 'right' }}>PE {r.peOi.toLocaleString('en-IN')} <span style={{ color: r.peChangeOiPercent >= 0 ? colors.bullish : colors.bearish }}>({r.peChangeOiPercent >= 0 ? '+' : ''}{r.peChangeOiPercent}%)</span></span>
                </div>
              ))}
            </div>
          </div>
        )}
        {error && <ErrorState message={error} />}
        {!chain && !error && <LoadingState label="Loading option chain..." />}
        {chain && (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.84rem' }}>
              <thead>
                <tr style={{ borderBottom: `1px solid ${colors.borderSubtle}`, color: colors.textSecondary }}>
                  <th style={{ padding: 8, textAlign: 'left' }}>CE OI</th>
                  <th style={{ padding: 8, textAlign: 'left' }}>CE Delta</th>
                  <th style={{ padding: 8, textAlign: 'left' }}>CE LTP</th>
                  <th style={{ padding: 8, textAlign: 'center' }}>STRIKE</th>
                  <th style={{ padding: 8, textAlign: 'right' }}>PE LTP</th>
                  <th style={{ padding: 8, textAlign: 'right' }}>PE Delta</th>
                  <th style={{ padding: 8, textAlign: 'right' }}>PE OI</th>
                </tr>
              </thead>
              <tbody>
                {chain.strikes.map((row) => {
                  const atm = chain.strikes.reduce((b, r) => (Math.abs(r.strike - chain.spotPrice) < Math.abs(b - chain.spotPrice) ? r.strike : b), chain.strikes[0].strike);
                  const isAtm = row.strike === atm;
                  return (
                    <tr
                      key={row.strike}
                      className="tabular-nums"
                      style={{
                        borderBottom: `1px solid ${colors.borderSubtle}`,
                        backgroundColor: isAtm ? 'rgba(124, 108, 255, 0.16)' : 'transparent',
                      }}
                    >
                      <td style={{ padding: 8 }}>{row.ce?.oi.toLocaleString('en-IN')}</td>
                      <td style={{ padding: 8 }}>{row.ce?.greeks.delta}</td>
                      <td style={{ padding: 8, color: colors.bullish, fontWeight: 600 }}>{row.ce?.ltp}</td>
                      <td style={{ padding: 8, textAlign: 'center', fontWeight: 500 }}>
                        {row.strike} {isAtm ? '• ATM' : ''}
                      </td>
                      <td style={{ padding: 8, textAlign: 'right', color: colors.bearish, fontWeight: 600 }}>{row.pe?.ltp}</td>
                      <td style={{ padding: 8, textAlign: 'right' }}>{row.pe?.greeks.delta}</td>
                      <td style={{ padding: 8, textAlign: 'right' }}>{row.pe?.oi.toLocaleString('en-IN')}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {chain && <StrategyBuilder chain={chain} />}
    </div>
  );
}
