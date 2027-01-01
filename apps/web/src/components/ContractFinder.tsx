'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { LineChart } from 'lucide-react';
import { contractIndices, PAPER_INDICES, PaperIndex, searchContracts } from '@atp/types';
import { Card, ErrorState, LoadingState } from './ui/Primitives';
import { apiClient } from '../lib/api';
import { ContractPrice, ContractRow, ContractSet, ContractType, chainPrices, contractRows } from '../lib/contracts';
import { ContractTicket, contractName as name, fmt2, shortDate, chip, field } from './ContractTicket';

const TYPES: Array<[ContractType, string]> = [['ALL', 'Everything'], ['FUT', 'Futures'], ['CE', 'Calls'], ['PE', 'Puts']];



/** A search over every expiry can match many contracts; only this many are listed and priced. */
const MAX_FOUND = 24;

/** Index futures and options that the paper engine can trade, with a ticket in whole lots. */
export function ContractFinder({ product, query = '' }: { product: 'NRML' | 'MIS'; query?: string }) {
  const [underlying, setUnderlying] = useState<PaperIndex>('NIFTY');
  const [set, setSet] = useState<ContractSet | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [expiry, setExpiry] = useState('');
  const [type, setType] = useState<ContractType>('ALL');
  const [strike, setStrike] = useState('');
  const [picked, setPicked] = useState<ContractRow | null>(null);
  const [prices, setPrices] = useState<Record<string, ContractPrice>>({});
  const [found, setFound] = useState<ContractSet[] | null>(null);
  const wanted = contractIndices(query).join(',');

  useEffect(() => {
    let alive = true;
    setFound(null);
    setPicked(null);
    setError(null);
    if (!wanted) return;
    Promise.all(wanted.split(',').map((u) => apiClient.getPaperContracts(u).then((r) => r.data)))
      .then((sets) => alive && setFound(sets))
      .catch((err) => alive && setError((err as Error).message));
    return () => { alive = false; };
  }, [wanted]);

  const matches = wanted && found ? searchContracts(query, found).filter((r) => type === 'ALL' || r.type === type) : [];
  const shown = matches.slice(0, MAX_FOUND);
  const shownKey = shown.map((r) => r.symbol).join(',');

  // Search results span expiries, so each row is priced with the quote the order would fill around.
  useEffect(() => {
    let alive = true;
    if (!shownKey) return;
    setPrices({});
    const load = async () => {
      const quotes = await Promise.all(
        shownKey.split(',').map((symbol) =>
          apiClient.getPaperQuote(symbol).then((r) => [symbol, { price: r.data.price, changePercent: r.data.changePercent }] as const).catch(() => null),
        ),
      );
      if (alive) setPrices(Object.fromEntries(quotes.filter((q) => q !== null)));
    };
    void load();
    const timer = setInterval(() => void load(), 10_000);
    return () => { alive = false; clearInterval(timer); };
  }, [shownKey]);

  useEffect(() => {
    let alive = true;
    setSet(null);
    setPicked(null);
    setError(null);
    apiClient
      .getPaperContracts(underlying)
      .then(({ data }) => {
        if (!alive) return;
        setSet(data);
        setExpiry(data.optionExpiries[0] ?? '');
      })
      .catch((err) => alive && setError((err as Error).message));
    return () => { alive = false; };
  }, [underlying]);

  // Option prices and day change come from the exchange chain; a future has only the engine's model price.
  useEffect(() => {
    let alive = true;
    if (wanted) return;
    setPrices({});
    if (!set || set.underlying !== underlying || !expiry) return;
    const load = async () => {
      const [chain, ...futures] = await Promise.all([
        apiClient.getOptionChain(underlying, expiry, 10).then((r) => r.data).catch(() => null),
        ...contractRows(set, expiry, 'FUT', '').map((row) =>
          apiClient.getPaperQuote(row.symbol).then((r) => [row.symbol, { price: r.data.price }] as const).catch(() => null),
        ),
      ]);
      if (alive) setPrices({ ...chainPrices(chain, set, expiry), ...Object.fromEntries(futures.filter((f) => f !== null)) });
    };
    void load();
    const timer = setInterval(() => void load(), 10_000);
    return () => { alive = false; clearInterval(timer); };
  }, [set, underlying, expiry, wanted]);

  const rows = wanted ? shown : set ? contractRows(set, expiry, type, strike) : [];
  const ready = wanted ? found !== null : set !== null;

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        {!wanted && PAPER_INDICES.map((u) => (
          <button key={u} type="button" onClick={() => setUnderlying(u)} style={chip(underlying === u)}>{u}</button>
        ))}
        {!wanted && <select aria-label="Option expiry" value={expiry} onChange={(e) => { setExpiry(e.target.value); setPicked(null); }} style={{ ...field, width: 150 }}>
          {set?.optionExpiries.map((d) => <option key={d} value={d}>{shortDate(d)}</option>)}
        </select>}
        {TYPES.map(([key, label]) => (
          <button key={key} type="button" onClick={() => setType(key)} style={chip(type === key)}>{label}</button>
        ))}
        {!wanted && <input aria-label="Strike" inputMode="numeric" placeholder="Strike" value={strike} onChange={(e) => setStrike(e.target.value)} style={{ ...field, width: 110 }} />}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 320px', gap: 16, alignItems: 'start' }}>
        <Card
          title={wanted ? 'Search results' : 'Index contracts'}
          subtitle={matches.length > MAX_FOUND ? `First ${MAX_FOUND} of ${matches.length}; add a strike or CE/PE to narrow it` : 'Pick a contract to see its price and trade it'}
        >
          {error ? (
            <ErrorState message={error} />
          ) : !ready ? (
            <LoadingState label="Loading contracts" />
          ) : rows.length === 0 ? (
            <div style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)' }}>No contract matches.</div>
          ) : (
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8125rem' }} className="tabular-nums">
              <thead>
                <tr style={{ borderBottom: '1px solid var(--border-subtle)', color: 'var(--text-secondary)', textAlign: 'left' }}>
                  <th style={{ padding: 8, fontWeight: 500 }}>Contract</th>
                  <th style={{ padding: 8, fontWeight: 500 }}>Expiry</th>
                  <th style={{ padding: 8, fontWeight: 500, textAlign: 'right' }}>Lot size</th>
                  <th style={{ padding: 8, fontWeight: 500, textAlign: 'right' }}>Last price</th>
                  <th style={{ padding: 8, fontWeight: 500, textAlign: 'right' }}>Change</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.symbol} style={{ borderBottom: '1px solid var(--border-subtle)', backgroundColor: picked?.symbol === r.symbol ? 'var(--bg-elevated)' : 'transparent' }}>
                    <td style={{ padding: 8 }}>
                      <button type="button" onClick={() => { setPicked(r); }} style={{ background: 'none', border: 'none', padding: 0, color: 'var(--text-primary)', fontWeight: 500, cursor: 'pointer' }}>
                        {name(r)}
                      </button>
                      {r.strike === (wanted ? found?.find((s) => s.underlying === r.underlying) : set)?.atmStrike && <span style={{ marginLeft: 6, fontSize: '0.6875rem', color: 'var(--text-muted)' }}>at the money</span>}
                    </td>
                    <td style={{ padding: 8, color: 'var(--text-secondary)' }}>{shortDate(r.expiry)}</td>
                    <td style={{ padding: 8, textAlign: 'right' }}>{r.lotSize}</td>
                    <td style={{ padding: 8, textAlign: 'right', whiteSpace: 'nowrap' }}>
                      {prices[r.symbol] ? `₹${fmt2(prices[r.symbol].price)}` : '—'}
                      {r.type === 'FUT' && prices[r.symbol] && <span style={{ marginLeft: 6, fontSize: '0.6875rem', color: 'var(--text-muted)' }}>model</span>}
                      {prices[r.symbol] && (
                        <Link href={`/chart/${r.type === 'FUT' ? 'future' : 'option'}?contract=${r.symbol}`} aria-label={`Details of ${name(r)}`} title={r.type === 'FUT' ? 'Details' : 'Chart and details'} style={{ marginLeft: 6, color: 'var(--text-secondary)', verticalAlign: 'middle' }}>
                          <LineChart size={13} />
                        </Link>
                      )}
                    </td>
                    <td style={{ padding: 8, textAlign: 'right', color: (prices[r.symbol]?.changePercent ?? 0) < 0 ? 'var(--bearish)' : prices[r.symbol]?.changePercent ? 'var(--bullish)' : 'var(--text-secondary)' }}>
                      {prices[r.symbol]?.changePercent === undefined ? '—' : `${prices[r.symbol].changePercent! > 0 ? '+' : ''}${prices[r.symbol].changePercent!.toFixed(2)}%`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>

        <ContractTicket key={picked?.symbol ?? 'none'} contract={picked} product={product} />
      </div>
    </div>
  );
}
