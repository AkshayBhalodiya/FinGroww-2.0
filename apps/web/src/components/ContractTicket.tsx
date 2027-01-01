'use client';

import { useEffect, useState } from 'react';
import { SetupDirection } from '@atp/types';
import { Card } from './ui/Primitives';
import { marketOrder, orderPrices, OrderTypeFields } from './OrderType';
import { OrderCost } from './OrderCost';
import { apiClient, submitOrderWithConfirm } from '../lib/api';
import { ContractRow } from '../lib/contracts';
import { tradingAccount } from '../lib/trading-account';

export const fmt2 = (n: number) => n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const shortDate = (iso: string) => new Date(`${iso}T00:00:00+05:30`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: '2-digit' });
export const contractName = (r: ContractRow) => `${r.underlying} ${r.strike ? `${r.strike} ${r.type}` : 'future'}`;

export const field = { height: 34, padding: '0 10px', borderRadius: 6, backgroundColor: 'var(--bg-elevated)', color: 'var(--text-primary)', border: '1px solid var(--border-subtle)', width: '100%', minWidth: 0 } as const;
export const chip = (on: boolean) => ({ height: 32, padding: '0 12px', borderRadius: 8, border: `1px solid ${on ? 'var(--border-strong)' : 'var(--border-subtle)'}`, backgroundColor: on ? 'var(--bg-elevated)' : 'transparent', color: on ? 'var(--text-primary)' : 'var(--text-secondary)', fontSize: '0.8125rem' });

/** Order ticket for one contract, in whole lots. Give it a `key` per contract so its fields start empty. */
export function ContractTicket({ contract, product }: { contract: ContractRow | null; product: 'NRML' | 'MIS' }) {
  const [price, setPrice] = useState<number | null>(null);
  const [lots, setLots] = useState(1);
  const [terms, setTerms] = useState(marketOrder);
  const [stop, setStop] = useState('');
  const [target, setTarget] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [placing, setPlacing] = useState(false);
  const symbol = contract?.symbol;

  useEffect(() => {
    let alive = true;
    setPrice(null);
    if (!symbol) return;
    const load = () => apiClient.getPaperQuote(symbol).then((r) => alive && setPrice(r.data.price)).catch(() => alive && setPrice(null));
    void load();
    const timer = setInterval(() => void load(), 5000);
    return () => { alive = false; clearInterval(timer); };
  }, [symbol]);

  const prices = price === null ? null : orderPrices(terms, price);

  async function place(side: SetupDirection) {
    if (!contract || !prices) return;
    setPlacing(true);
    setMessage(null);
    try {
      const account = await tradingAccount();
      const buying = side === SetupDirection.BUY;
      const res = await submitOrderWithConfirm({
        accountId: account.id,
        symbol: contract.symbol,
        side,
        ...prices,
        quantity: lots * contract.lotSize,
        stopLoss: buying && Number(stop) > 0 ? Number(stop) : undefined,
        targetPrice: buying && Number(target) > 0 ? Number(target) : undefined,
        trailingSl: buying && Number(stop) > 0,
        product,
        clientOrderId: `fno-${contract.symbol}-${Date.now()}`,
      });
      setMessage(`${side} ${contractName(contract)} x${res.data.quantity} ${res.data.status} at ₹${fmt2(res.data.fillPrice ?? prices.requestedPrice)} in ${account.name}.`);
    } catch (err) {
      setMessage(`Error: ${(err as Error).message}`);
    } finally {
      setPlacing(false);
    }
  }

  return (
    <Card title={contract ? contractName(contract) : 'Contract ticket'} subtitle={contract ? `Expires ${shortDate(contract.expiry)}` : 'Nothing picked yet'}>
      {!contract ? (
        <div style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)' }}>Pick a contract from the list.</div>
      ) : (
        <div style={{ display: 'grid', gap: 10, fontSize: '0.8125rem' }} className="tabular-nums">
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span style={{ color: 'var(--text-secondary)' }}>Estimated price</span>
            <span style={{ fontWeight: 500 }}>{price === null ? '—' : `₹${fmt2(price)}`}</span>
          </div>
          <OrderTypeFields value={terms} onChange={setTerms} />
          <label style={{ display: 'grid', gap: 4 }}>
            <span>Lots ({lots * contract.lotSize} units)</span>
            <input type="number" min={1} value={lots} onChange={(e) => setLots(Math.max(1, Math.floor(Number(e.target.value)) || 1))} style={field} />
          </label>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span style={{ color: 'var(--text-secondary)' }}>Estimated value</span>
            <span>{!prices ? '—' : `₹${fmt2(prices.requestedPrice * lots * contract.lotSize)}`}</span>
          </div>
          {prices && <OrderCost symbol={contract.symbol} quantity={lots * contract.lotSize} price={prices.requestedPrice} product={product} />}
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
            <button type="button" disabled={placing || !prices} onClick={() => void place(SetupDirection.BUY)} style={{ ...chip(true), height: 36, color: 'var(--bullish)' }}>Buy</button>
            <button type="button" disabled={placing || !prices} onClick={() => void place(SetupDirection.SELL)} style={{ ...chip(true), height: 36, color: 'var(--bearish)' }}>Sell held</button>
          </div>
          {message && <div style={{ padding: '8px 10px', borderRadius: 8, border: '1px solid var(--border-strong)' }}>{message}</div>}
        </div>
      )}
    </Card>
  );
}
