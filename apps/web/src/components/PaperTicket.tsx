'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { PaperAccountDto, PaperPositionDto, SetupDirection } from '@atp/types';
import { apiClient, submitOrderWithConfirm } from '../lib/api';

const money = (n: number) => `${n < 0 ? '-' : ''}₹${Math.abs(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const field = { height: 32, padding: '0 10px', borderRadius: 6, backgroundColor: 'var(--bg-surface)', color: 'var(--text-primary)', border: '1px solid var(--border-subtle)', width: '100%' } as const;
const label = { display: 'grid', gap: 4, color: 'var(--text-secondary)' } as const;
const toggle = (on: boolean) => ({ ...field, fontWeight: 500, backgroundColor: on ? 'var(--bg-elevated)' : 'transparent', borderColor: on ? 'var(--border-strong)' : 'var(--border-subtle)' }) as const;

/** A paper order ticket for one share, in the portfolio chosen at the top of the app. */
export function PaperTicket({ symbol, isIndex, livePrice, plan }: {
  symbol: string;
  isIndex: boolean;
  livePrice?: number;
  /** A buy plan to copy into the ticket; a new object copies again. */
  plan?: { stop: number; target: number } | null;
}) {
  const [account, setAccount] = useState<PaperAccountDto | null>(null);
  const [position, setPosition] = useState<PaperPositionDto | null>(null);
  const [quote, setQuote] = useState<number | null>(null);
  const [side, setSide] = useState<SetupDirection>(SetupDirection.BUY);
  const [type, setType] = useState<'MARKET' | 'LIMIT'>('MARKET');
  const [qty, setQty] = useState(1);
  const [limit, setLimit] = useState('');
  const [stop, setStop] = useState('');
  const [target, setTarget] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    const accounts = (await apiClient.listPaperAccounts()).data;
    const saved = window.localStorage.getItem('atp_active_paper_account');
    const current = accounts.find((a) => a.id === saved) ?? accounts[0] ?? null;
    setAccount(current);
    const positions = current ? (await apiClient.listPaperPositions(current.id)).data : [];
    setPosition(positions.find((p) => p.symbol === symbol && p.quantity !== 0) ?? null);
  }, [symbol]);

  useEffect(() => {
    setQuote(null);
    setMessage(null);
    setLimit('');
    setStop('');
    setTarget('');
    if (isIndex) return;
    load().catch((err) => setMessage((err as Error).message));
    apiClient.getPaperQuote(symbol).then((r) => setQuote(r.data.price)).catch(() => {});
  }, [symbol, isIndex, load]);

  useEffect(() => {
    if (!plan) return;
    setSide(SetupDirection.BUY);
    setStop(String(plan.stop));
    setTarget(String(plan.target));
  }, [plan]);

  const market = livePrice ?? quote;
  const price = type === 'LIMIT' ? Number(limit) || null : market;
  const sl = Number(stop) > 0 ? Number(stop) : undefined;
  const goal = Number(target) > 0 ? Number(target) : undefined;
  const direction = side === SetupDirection.BUY ? 1 : -1;
  const risk = price && sl ? (price - sl) * direction * qty : null;
  const reward = price && goal ? (goal - price) * direction * qty : null;

  async function run(action: () => Promise<string>) {
    setBusy(true);
    setMessage(null);
    try {
      setMessage(await action());
      await load();
    } catch (err) {
      setMessage((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const place = () => run(async () => {
    const res = await submitOrderWithConfirm({
      accountId: account!.id,
      symbol,
      side,
      orderType: type,
      quantity: qty,
      requestedPrice: price!,
      stopLoss: sl,
      targetPrice: goal,
      trailingSl: sl !== undefined,
      clientOrderId: `chart-${symbol}-${Date.now()}`,
    });
    return `Order ${res.data.status}${res.data.fillPrice ? ` at ${money(res.data.fillPrice)}` : ''}`;
  });

  const exit = () => run(async () => {
    if (!window.confirm(`Sell the whole ${symbol} position (${position!.quantity})?`)) return 'Nothing was sold.';
    const res = await apiClient.closePaperPosition(account!.id, symbol, `chart-exit-${symbol}-${Date.now()}`);
    return `Sold at ${money(res.data.fillPrice ?? 0)}`;
  });

  return (
    <div className="tabular-nums" style={{ padding: 16, borderRadius: 12, border: '1px solid var(--border-subtle)', display: 'grid', gap: 10, fontSize: '0.8125rem' }}>
      <div style={{ fontWeight: 500, fontSize: '0.9375rem' }}>Paper order{account ? ` · ${account.name}` : ''}</div>
      {isIndex ? (
        <div style={{ color: 'var(--text-secondary)' }}>
          An index cannot be bought itself. Trade its options from the{' '}
          <Link href={`/options?symbol=${encodeURIComponent(symbol)}`} style={{ color: 'var(--text-primary)', textDecoration: 'underline' }}>option chain</Link>.
        </div>
      ) : (
        <>
          {position && (
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, padding: 8, borderRadius: 8, backgroundColor: 'var(--bg-elevated)' }}>
              <span>
                Holding {position.quantity} at {money(position.averagePrice)}
                {market ? <span style={{ color: (market - position.averagePrice) * position.quantity >= 0 ? 'var(--bullish)' : 'var(--bearish)' }}> · {money((market - position.averagePrice) * position.quantity)}</span> : null}
              </span>
              <button type="button" style={{ ...field, width: 'auto' }} disabled={busy} onClick={exit}>Exit</button>
            </div>
          )}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
            {[SetupDirection.BUY, SetupDirection.SELL].map((s) => (
              <button key={s} type="button" aria-pressed={side === s} style={{ ...toggle(side === s), color: s === SetupDirection.BUY ? 'var(--bullish)' : 'var(--bearish)' }} onClick={() => setSide(s)}>{s}</button>
            ))}
            {(['MARKET', 'LIMIT'] as const).map((t) => (
              <button key={t} type="button" aria-pressed={type === t} style={toggle(type === t)} onClick={() => setType(t)}>{t === 'MARKET' ? 'Market' : 'Limit'}</button>
            ))}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <label style={label}><span>Qty</span><input style={field} type="number" min={1} value={qty} onChange={(e) => setQty(Math.max(1, Math.floor(Number(e.target.value)) || 1))} /></label>
            <label style={label}><span>{type === 'LIMIT' ? 'Limit price' : 'Price now'}</span><input style={field} type="number" disabled={type === 'MARKET'} value={type === 'LIMIT' ? limit : market ?? ''} onChange={(e) => setLimit(e.target.value)} /></label>
            <label style={label}><span>Stop-loss (optional)</span><input style={field} type="number" value={stop} onChange={(e) => setStop(e.target.value)} /></label>
            <label style={label}><span>Target (optional)</span><input style={field} type="number" value={target} onChange={(e) => setTarget(e.target.value)} /></label>
          </div>
          <div style={{ color: 'var(--text-secondary)' }}>
            Order value {price ? money(price * qty) : '—'}
            {risk !== null && ` · at stop ${money(-risk)}`}
            {reward !== null && ` · at target ${money(reward)}`}
            {risk !== null && reward !== null && risk > 0 && ` · ${(reward / risk).toFixed(1)}R`}
          </div>
          {!account && <div style={{ color: 'var(--text-muted)' }}>Create a portfolio in <Link href="/portfolios" style={{ textDecoration: 'underline' }}>Portfolios</Link> first.</div>}
          <button type="button" disabled={busy || !account || !price} onClick={place} style={{ height: 36, borderRadius: 8, border: 'none', backgroundColor: '#ededed', color: '#141415', fontWeight: 500 }}>
            Place paper {side}
          </button>
        </>
      )}
      {message && <div role="status" style={{ color: 'var(--text-secondary)' }}>{message}</div>}
    </div>
  );
}
