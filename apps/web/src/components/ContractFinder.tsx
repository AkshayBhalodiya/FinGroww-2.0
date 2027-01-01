'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { LineChart } from 'lucide-react';
import { contractIndices, PAPER_INDICES, PaperIndex, searchContracts, SetupDirection } from '@atp/types';
import { Card, ErrorState, LoadingState } from './ui/Primitives';
import { apiClient, submitOrderWithConfirm } from '../lib/api';
import { ContractPrice, ContractRow, ContractSet, ContractType, chainPrices, contractRows } from '../lib/contracts';
import { tradingAccount } from '../lib/trading-account';

const TYPES: Array<[ContractType, string]> = [['ALL', 'Everything'], ['FUT', 'Futures'], ['CE', 'Calls'], ['PE', 'Puts']];

const fmt2 = (n: number) => n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const shortDate = (iso: string) => new Date(`${iso}T00:00:00+05:30`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: '2-digit' });
const name = (r: ContractRow) => `${r.underlying} ${r.strike ? `${r.strike} ${r.type}` : 'future'}`;

const field = { height: 34, padding: '0 10px', borderRadius: 6, backgroundColor: 'var(--bg-elevated)', color: 'var(--text-primary)', border: '1px solid var(--border-subtle)', width: '100%', minWidth: 0 } as const;
const chip = (on: boolean) => ({ height: 32, padding: '0 12px', borderRadius: 8, border: `1px solid ${on ? 'var(--border-strong)' : 'var(--border-subtle)'}`, backgroundColor: on ? 'var(--bg-elevated)' : 'transparent', color: on ? 'var(--text-primary)' : 'var(--text-secondary)', fontSize: '0.8125rem' });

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
  const [price, setPrice] = useState<number | null>(null);
  const [lots, setLots] = useState(1);
  const [stop, setStop] = useState('');
  const [target, setTarget] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [placing, setPlacing] = useState(false);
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

  useEffect(() => {
    let alive = true;
    setPrice(null);
    if (!picked) return;
    const load = () =>
      apiClient.getPaperQuote(picked.symbol).then((r) => alive && setPrice(r.data.price)).catch(() => alive && setPrice(null));
    void load();
    const timer = setInterval(() => void load(), 5000);
    return () => { alive = false; clearInterval(timer); };
  }, [picked]);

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

  async function place(side: SetupDirection) {
    if (!picked || price === null) return;
    setPlacing(true);
    setMessage(null);
    try {
      const account = await tradingAccount();
      const buying = side === SetupDirection.BUY;
      const res = await submitOrderWithConfirm({
        accountId: account.id,
        symbol: picked.symbol,
        side,
        orderType: 'MARKET',
        quantity: lots * picked.lotSize,
        requestedPrice: price,
        stopLoss: buying && Number(stop) > 0 ? Number(stop) : undefined,
        targetPrice: buying && Number(target) > 0 ? Number(target) : undefined,
        trailingSl: buying && Number(stop) > 0,
        product,
        clientOrderId: `fno-${picked.symbol}-${Date.now()}`,
      });
      setMessage(`${side} ${name(picked)} x${res.data.quantity} ${res.data.status} at ₹${fmt2(res.data.fillPrice ?? price)} in ${account.name}.`);
    } catch (err) {
      setMessage(`Error: ${(err as Error).message}`);
    } finally {
      setPlacing(false);
    }
  }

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

      {message && <div style={{ padding: '10px 12px', borderRadius: 8, border: '1px solid var(--border-strong)', fontSize: '0.8125rem' }}>{message}</div>}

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
                      <button type="button" onClick={() => { setPicked(r); setLots(1); setStop(''); setTarget(''); setMessage(null); }} style={{ background: 'none', border: 'none', padding: 0, color: 'var(--text-primary)', fontWeight: 500, cursor: 'pointer' }}>
                        {name(r)}
                      </button>
                      {r.strike === (wanted ? found?.find((s) => s.underlying === r.underlying) : set)?.atmStrike && <span style={{ marginLeft: 6, fontSize: '0.6875rem', color: 'var(--text-muted)' }}>at the money</span>}
                    </td>
                    <td style={{ padding: 8, color: 'var(--text-secondary)' }}>{shortDate(r.expiry)}</td>
                    <td style={{ padding: 8, textAlign: 'right' }}>{r.lotSize}</td>
                    <td style={{ padding: 8, textAlign: 'right', whiteSpace: 'nowrap' }}>
                      {prices[r.symbol] ? `₹${fmt2(prices[r.symbol].price)}` : '—'}
                      {r.type === 'FUT' && prices[r.symbol] && <span style={{ marginLeft: 6, fontSize: '0.6875rem', color: 'var(--text-muted)' }}>model</span>}
                      {r.type !== 'FUT' && prices[r.symbol] && (
                        <Link href={`/chart/option?contract=${r.symbol}`} aria-label={`Chart of ${name(r)}`} title="Premium chart" style={{ marginLeft: 6, color: 'var(--text-secondary)', verticalAlign: 'middle' }}>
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

        <Card title={picked ? name(picked) : 'Contract ticket'} subtitle={picked ? `Expires ${shortDate(picked.expiry)}` : 'Nothing picked yet'}>
          {!picked ? (
            <div style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)' }}>Pick a contract from the list.</div>
          ) : (
            <div style={{ display: 'grid', gap: 10, fontSize: '0.8125rem' }} className="tabular-nums">
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: 'var(--text-secondary)' }}>Estimated price</span>
                <span style={{ fontWeight: 500 }}>{price === null ? '—' : `₹${fmt2(price)}`}</span>
              </div>
              <label style={{ display: 'grid', gap: 4 }}>
                <span>Lots ({lots * picked.lotSize} units)</span>
                <input type="number" min={1} value={lots} onChange={(e) => setLots(Math.max(1, Math.floor(Number(e.target.value)) || 1))} style={field} />
              </label>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}>
                <label style={{ display: 'grid', gap: 4 }}>
                  <span>Stop-loss</span>
                  <input type="number" value={stop} onChange={(e) => setStop(e.target.value)} style={field} />
                </label>
                <label style={{ display: 'grid', gap: 4 }}>
                  <span>Target</span>
                  <input type="number" value={target} onChange={(e) => setTarget(e.target.value)} style={field} />
                </label>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}>
                <button type="button" disabled={placing || price === null} onClick={() => void place(SetupDirection.BUY)} style={{ ...chip(true), height: 36, color: 'var(--bullish)' }}>Buy</button>
                <button type="button" disabled={placing || price === null} onClick={() => void place(SetupDirection.SELL)} style={{ ...chip(true), height: 36, color: 'var(--bearish)' }}>Sell held</button>
              </div>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
