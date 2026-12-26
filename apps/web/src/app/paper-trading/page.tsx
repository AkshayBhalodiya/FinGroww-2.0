'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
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

    const [accountResult, orderResult, positionResult] = await Promise.all([
      apiClient.getPaperAccount(selected.id),
      apiClient.listPaperOrders(selected.id),
      apiClient.listPaperPositions(selected.id),
    ]);
    setAccount(accountResult.data);
    setOrders(orderResult.data);
    setPositions(positionResult.data);
  }, []);

  useEffect(() => {
    loadAccountData()
      .catch((err) => setError((err as Error).message))
      .finally(() => setLoading(false));
  }, [loadAccountData]);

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
                <button type="submit" disabled={working} style={{ padding: '9px 16px', borderRadius: 8, border: 'none', backgroundColor: colors.bullish, color: '#fff', fontWeight: 700 }}>
                  {working ? 'Submitting...' : 'Simulate buy'}
                </button>
                <button type="button" disabled={working} onClick={() => void onSubmitOrder(SetupDirection.SELL)} style={{ padding: '9px 16px', borderRadius: 8, border: 'none', backgroundColor: colors.bearish, color: '#fff', fontWeight: 700 }}>
                  Simulate sell
                </button>
              </div>
              <div style={{ color: colors.textMuted, fontSize: '0.78rem' }}>
                Enter the reference price yourself. This simulator does not fetch a live quote or place real orders.
              </div>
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
                  <div key={position.symbol} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', padding: '11px 12px', borderRadius: 9, backgroundColor: colors.bgElevated }}>
                    <strong>{position.symbol}</strong>
                    <span>Qty {position.quantity} · Avg ₹{position.averagePrice.toLocaleString('en-IN')} · Realized P&L ₹{position.realizedPnl.toLocaleString('en-IN')}</span>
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
        </>
      )}
    </div>
  );
}
