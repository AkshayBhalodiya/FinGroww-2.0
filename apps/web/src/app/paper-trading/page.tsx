'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { PaperAccountDto, PaperOrderDto, PaperPositionDto, SetupDirection } from '@atp/types';
import { createClientOrderId } from '@atp/api-client';
import { colors } from '@atp/ui-tokens';
import { Card, EmptyState, ErrorState, LoadingState } from '../../components/ui/Primitives';
import { BarList, SplitBar } from '../../components/ui/Charts';
import { apiClient } from '../../lib/api';

const fieldStyle = {
  padding: '9px 11px',
  borderRadius: 8,
  backgroundColor: colors.bgElevated,
  color: colors.textPrimary,
  border: `1px solid ${colors.borderSubtle}`,
  minWidth: 120,
};

export default function PaperTradingPage() {
  const [accounts, setAccounts] = useState<PaperAccountDto[]>([]);
  const [account, setAccount] = useState<PaperAccountDto | null>(null);
  const [orders, setOrders] = useState<PaperOrderDto[]>([]);
  const [positions, setPositions] = useState<PaperPositionDto[]>([]);
  const [fills, setFills] = useState<Array<{ id: string; orderId: string; cashDelta: number; charges: number; createdAt?: string }>>([]);
  const [reconcileInfo, setReconcileInfo] = useState<{ expectedCash: number; actualCash: number; balanced: boolean } | null>(null);
  const [sessionStream, setSessionStream] = useState<{ label: string; snapshotAt: string; enabled: boolean; symbols: string[] } | null>(null);
  const [quoteMeta, setQuoteMeta] = useState<string | null>(null);
  const [symbol, setSymbol] = useState('RELIANCE');
  const [quantity, setQuantity] = useState('10');
  const [price, setPrice] = useState('');
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pendingOrderRequest = useRef<{ fingerprint: string; clientOrderId: string } | null>(null);

  const loadAccountData = useCallback(async (accountId?: string) => {
    const accountResponse = await apiClient.listPaperAccounts();
    setAccounts(accountResponse.data);
    const selected = accountResponse.data.find((item) => item.id === accountId) ?? accountResponse.data[0];
    if (!selected) {
      setAccount(null);
      setOrders([]);
      setPositions([]);
      return;
    }

    const [accountResult, orderResult, positionResult, fillResult] = await Promise.all([
      apiClient.getPaperAccount(selected.id),
      apiClient.listPaperOrders(selected.id),
      apiClient.listPaperPositions(selected.id),
      apiClient.listPaperFills(selected.id),
    ]);
    setAccount(accountResult.data);
    setOrders(orderResult.data);
    setPositions(positionResult.data);
    setFills(fillResult.data);
    setReconcileInfo(null);
  }, []);

  useEffect(() => {
    loadAccountData()
      .catch((err) => setError((err as Error).message))
      .finally(() => setLoading(false));
  }, [loadAccountData]);

  useEffect(() => {
    if (!account?.id) return;
    const token = window.localStorage.getItem('atp_access_token');
    if (!token) return;
    const apiBase = (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000').replace(/\/+$/, '');
    const socket = io(`${apiBase}/ws`, { auth: { token }, transports: ['websocket'] });
    socket.on('connect', () => {
      socket.emit('paper.subscribe', { accountId: account.id });
    });
    socket.on('paper.session', (payload: { label?: string; snapshotAt?: string; enabled?: boolean; symbols?: string[] }) => {
      if (payload?.snapshotAt) {
        setSessionStream({
          label: payload.label ?? 'SIMULATED',
          snapshotAt: payload.snapshotAt,
          enabled: Boolean(payload.enabled),
          symbols: Array.isArray(payload.symbols) ? payload.symbols : [],
        });
      }
    });
    return () => {
      socket.disconnect();
    };
  }, [account?.id]);

  async function onCreateAccount() {
    setWorking(true);
    setError(null);
    try {
      const response = await apiClient.createPaperAccount('Virtual Desk', 100000);
      await loadAccountData(response.data.id);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setWorking(false);
    }
  }

  async function onSubmitOrder(side: SetupDirection) {
    const parsedQuantity = Number(quantity);
    const parsedPrice = Number(price);
    if (!account) return;
    if (!symbol.trim() || !Number.isInteger(parsedQuantity) || parsedQuantity < 1 || !Number.isFinite(parsedPrice) || parsedPrice < 0.05) {
      setError('Enter a symbol, a whole-number quantity, and a reference price of at least ₹0.05.');
      return;
    }

    setWorking(true);
    setError(null);
    try {
      const fingerprint = JSON.stringify([
        account.id,
        symbol.trim().toUpperCase(),
        side,
        parsedQuantity,
        parsedPrice,
      ]);
      if (pendingOrderRequest.current?.fingerprint !== fingerprint) {
        pendingOrderRequest.current = { fingerprint, clientOrderId: createClientOrderId() };
      }
      const requestId = pendingOrderRequest.current.clientOrderId;
      await apiClient.submitPaperOrder({
        accountId: account.id,
        symbol: symbol.trim().toUpperCase(),
        side,
        orderType: 'MARKET',
        quantity: parsedQuantity,
        requestedPrice: parsedPrice,
        clientOrderId: requestId,
      });
      pendingOrderRequest.current = null;
      await loadAccountData(account.id);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setWorking(false);
    }
  }

  async function onClosePosition(posSymbol: string) {
    if (!account) return;
    setWorking(true);
    setError(null);
    try {
      await apiClient.closePaperPosition(account.id, posSymbol, createClientOrderId());
      await loadAccountData(account.id);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setWorking(false);
    }
  }

  async function onExportTradesCsv() {
    if (!account) return;
    setWorking(true);
    setError(null);
    try {
      const csv = await apiClient.exportPaperTradesCsv(account.id);
      const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv; charset=utf-8' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `paper-trades-${account.id}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setWorking(false);
    }
  }

  async function onFetchQuote() {
    if (!symbol.trim()) return;
    setWorking(true);
    setError(null);
    try {
      const res = await apiClient.getQuote(symbol.trim().toUpperCase());
      setPrice(String(res.data.price));
      setQuoteMeta(`${res.data.source} (${res.data.label}) at ${new Date(res.data.asOf).toLocaleTimeString()}`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setWorking(false);
    }
  }

  async function onReconcile() {
    if (!account) return;
    setWorking(true);
    setError(null);
    try {
      const res = await apiClient.reconcilePaperAccount(account.id);
      setReconcileInfo({ expectedCash: res.data.expectedCash, actualCash: res.data.actualCash, balanced: res.data.balanced });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setWorking(false);
    }
  }

  return (
    <div style={{ display: 'grid', gap: 20 }}>
      <Card
        title="Paper Trading"
        subtitle="Practice with virtual funds. Every order is simulated with slippage and charges; no broker order is placed."
      >
        {error && <ErrorState message={error} />}
        {loading ? (
          <LoadingState label="Loading your virtual trading accounts..." />
        ) : !account ? (
          <div style={{ display: 'grid', gap: 12, justifyItems: 'start' }}>
            <p style={{ margin: 0, color: colors.textSecondary }}>
              Create a ₹1,00,000 virtual account to practice with simulated fills and costs.
            </p>
            <button
              onClick={onCreateAccount}
              disabled={working}
              style={{ padding: '10px 16px', borderRadius: 8, border: 'none', backgroundColor: colors.brandPrimary, color: '#fff', fontWeight: 700 }}
            >
              {working ? 'Creating account...' : 'Create virtual account'}
            </button>
          </div>
        ) : (
          <div style={{ display: 'grid', gap: 18 }}>
            {accounts.length > 1 && (
              <label style={{ display: 'grid', gap: 6, maxWidth: 320, color: colors.textSecondary, fontSize: '0.84rem' }}>
                Trading account
                <select
                  value={account.id}
                  onChange={(event) => {
                    setLoading(true);
                    setError(null);
                    loadAccountData(event.target.value)
                      .catch((err) => setError((err as Error).message))
                      .finally(() => setLoading(false));
                  }}
                  style={fieldStyle}
                >
                  {accounts.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                </select>
              </label>
            )}

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10 }}>
              {[
                ['Virtual cash', `₹${account.cashBalance.toLocaleString('en-IN')}`],
                ['Realized P&L', `₹${account.realizedPnl.toLocaleString('en-IN')}`],
                ['Charges paid', `₹${account.totalChargesPaid.toLocaleString('en-IN')}`],
              ].map(([label, value]) => (
                <div key={label} style={{ padding: 14, borderRadius: 10, backgroundColor: colors.bgElevated, border: `1px solid ${colors.borderSubtle}` }}>
                  <div style={{ color: colors.textMuted, fontSize: '0.74rem', fontWeight: 700, textTransform: 'uppercase' }}>{label}</div>
                  <div style={{ color: colors.textPrimary, fontSize: '1.15rem', fontWeight: 800, marginTop: 4 }}>{value}</div>
                </div>
              ))}
            </div>

            <form
              onSubmit={(event) => {
                event.preventDefault();
                void onSubmitOrder(SetupDirection.BUY);
              }}
              style={{ display: 'grid', gap: 10 }}
            >
              <div style={{ color: colors.textPrimary, fontWeight: 700 }}>Place a simulated market order</div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <input aria-label="Symbol" value={symbol} onChange={(event) => setSymbol(event.target.value)} placeholder="Symbol" style={fieldStyle} />
                <input aria-label="Quantity" type="number" min={1} step={1} value={quantity} onChange={(event) => setQuantity(event.target.value)} placeholder="Quantity" style={fieldStyle} />
                <input aria-label="Reference price" type="number" min={0.05} step="0.05" value={price} onChange={(event) => setPrice(event.target.value)} placeholder="Reference price (₹)" style={fieldStyle} />
                <button type="button" disabled={working} onClick={() => void onFetchQuote()} style={{ padding: '9px 14px', borderRadius: 8, border: `1px solid ${colors.borderSubtle}`, backgroundColor: 'transparent', color: colors.textPrimary, fontWeight: 600, cursor: 'pointer' }}>
                  Fetch price
                </button>
                <button type="submit" disabled={working} style={{ padding: '9px 16px', borderRadius: 8, border: 'none', backgroundColor: colors.bullish, color: '#fff', fontWeight: 700 }}>
                  {working ? 'Submitting...' : 'Simulate buy'}
                </button>
                <button type="button" disabled={working} onClick={() => void onSubmitOrder(SetupDirection.SELL)} style={{ padding: '9px 16px', borderRadius: 8, border: 'none', backgroundColor: colors.bearish, color: '#fff', fontWeight: 700 }}>
                  Simulate sell
                </button>
              </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
              <div style={{ color: colors.textMuted, fontSize: '0.78rem' }}>
                {quoteMeta ? `Fetched from ${quoteMeta}.` : 'Use "Fetch price" (NSE/Yahoo) or enter a reference price yourself.'}
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  disabled={working}
                  onClick={() => void onReconcile()}
                  style={{ padding: '7px 12px', borderRadius: 8, border: `1px solid ${colors.borderSubtle}`, backgroundColor: 'transparent', color: colors.textPrimary, fontWeight: 600, cursor: 'pointer' }}
                >
                  Reconcile ledger
                </button>
                <button
                  type="button"
                  disabled={working}
                  onClick={() => void onExportTradesCsv()}
                  style={{ padding: '7px 12px', borderRadius: 8, border: `1px solid ${colors.borderSubtle}`, backgroundColor: 'transparent', color: colors.textPrimary, fontWeight: 600, cursor: 'pointer' }}
                >
                  Export trades (CSV)
                </button>
              </div>
            </div>
            {reconcileInfo && (
              <div style={{ padding: '8px 12px', borderRadius: 8, backgroundColor: colors.bgElevated, fontSize: '0.84rem', color: reconcileInfo.balanced ? colors.bullish : colors.bearish }}>
                Ledger {reconcileInfo.balanced ? 'BALANCED' : 'MISMATCH'} · Expected ₹{reconcileInfo.expectedCash.toLocaleString('en-IN')} · Actual ₹{reconcileInfo.actualCash.toLocaleString('en-IN')}
              </div>
            )}
            {sessionStream && (
              <div style={{ padding: '8px 12px', borderRadius: 8, backgroundColor: colors.bgElevated, fontSize: '0.82rem', color: colors.textSecondary }}>
                <strong>Auto-session stream ({sessionStream.label})</strong> · {sessionStream.enabled ? 'ENABLED' : 'OFF'} · Symbols: {sessionStream.symbols.length ? sessionStream.symbols.join(', ') : 'None'} · Snapshot {new Date(sessionStream.snapshotAt).toLocaleTimeString()}
              </div>
            )}
            </form>
          </div>
        )}
      </Card>

      {!loading && account && (
        <>
          <Card title="Account breakdown" subtitle="Where the virtual money sits, and realised results">
            {(() => {
              const invested = positions.reduce((a, p) => a + p.quantity * p.averagePrice, 0);
              return (
                <div style={{ display: 'grid', gap: 22 }}>
                  <div>
                    <div style={{ fontSize: '0.82rem', fontWeight: 700, color: colors.textSecondary, marginBottom: 10 }}>Cash vs invested (at cost)</div>
                    <SplitBar parts={[
                      { label: 'Cash ₹' + Math.round(account.cashBalance).toLocaleString('en-IN'), value: Math.max(account.cashBalance, 0), color: colors.info },
                      { label: 'Invested ₹' + Math.round(invested).toLocaleString('en-IN'), value: invested, color: colors.brandPrimary },
                    ]} />
                  </div>
                  {positions.length > 0 && (
                    <div>
                      <div style={{ fontSize: '0.82rem', fontWeight: 700, color: colors.textSecondary, marginBottom: 10 }}>Realised P&amp;L by symbol</div>
                      <BarList diverging format={(v) => (v >= 0 ? '+' : '−') + '₹' + Math.abs(Math.round(v)).toLocaleString('en-IN')} rows={positions.map((p) => ({ label: p.symbol, value: p.realizedPnl, sub: 'Qty ' + p.quantity }))} />
                    </div>
                  )}
                  <div>
                    <div style={{ fontSize: '0.82rem', fontWeight: 700, color: colors.textSecondary, marginBottom: 10 }}>Equity vs starting balance</div>
                    <BarList format={(v) => '₹' + Math.round(v).toLocaleString('en-IN')} rows={[
                      { label: 'Start', value: account.initialBalance },
                      { label: 'Now', value: account.cashBalance + invested },
                      { label: 'Charges', value: account.totalChargesPaid },
                    ]} />
                  </div>
                </div>
              );
            })()}
          </Card>


          <Card title="Open simulated positions" subtitle="Average entry and realized P&L from your virtual fills">
            {positions.length === 0 ? (
              <EmptyState title="No positions yet" description="Simulate a buy order to start your paper portfolio." />
            ) : (
              <div style={{ display: 'grid', gap: 8 }}>
                {positions.map((position) => (
                  <div key={position.symbol} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', padding: '11px 12px', borderRadius: 9, backgroundColor: colors.bgElevated }}>
                    <div>
                      <strong>{position.symbol}</strong>{' '}
                      <span>Qty {position.quantity} · Avg ₹{position.averagePrice.toLocaleString('en-IN')} · Realized P&L ₹{position.realizedPnl.toLocaleString('en-IN')}</span>
                    </div>
                    {position.quantity > 0 && (
                      <button
                        type="button"
                        disabled={working}
                        onClick={() => void onClosePosition(position.symbol)}
                        style={{ padding: '6px 12px', borderRadius: 7, border: 'none', backgroundColor: colors.bearish, color: '#fff', fontWeight: 600, cursor: 'pointer' }}
                      >
                        Close at market
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card title="Recent simulated orders" subtitle="Latest fills in this virtual account">
            {orders.length === 0 ? (
              <EmptyState title="No orders yet" description="Your simulated fills will appear here." />
            ) : (
              <div style={{ display: 'grid', gap: 8 }}>
                {orders.map((order) => (
                  <div key={order.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', padding: '11px 12px', borderRadius: 9, backgroundColor: colors.bgElevated, fontSize: '0.86rem' }}>
                    <strong style={{ color: order.side === SetupDirection.BUY ? colors.bullish : colors.bearish }}>
                      {order.side} {order.quantity} {order.symbol}
                    </strong>
                    <span>Fill ₹{order.fillPrice?.toLocaleString('en-IN') ?? '—'} · Charges ₹{order.charges.toLocaleString('en-IN')} · {order.status}</span>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card title="Ledger & fills" subtitle="Immutable cash ledger entries backing this virtual account">
            {fills.length === 0 ? (
              <EmptyState title="No ledger entries yet" description="Filled orders will record immutable cash deltas here." />
            ) : (
              <div style={{ display: 'grid', gap: 6 }}>
                {fills.slice(0, 20).map((f) => (
                  <div key={f.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', padding: '9px 12px', borderRadius: 8, backgroundColor: colors.bgElevated, fontSize: '0.84rem' }}>
                    <strong style={{ color: f.cashDelta >= 0 ? colors.bullish : colors.bearish }}>
                      {f.cashDelta >= 0 ? '+' : '−'}₹{Math.abs(f.cashDelta).toLocaleString('en-IN')}
                    </strong>
                    <span>Charges ₹{f.charges.toLocaleString('en-IN')} · Order {f.orderId.slice(-6)}</span>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
