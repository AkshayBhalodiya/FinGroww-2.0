'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowUpRight, LineChart } from 'lucide-react';
import { isLiveChain, OptionChainSnapshotDto, OptionType, SetupDirection } from '@atp/types';
import { Card, ErrorState, LoadingState } from '../../components/ui/Primitives';
import { OiChart } from '../../components/ui/Charts';
import { apiClient } from '../../lib/api';
import { parseChainFilter } from '../../lib/contracts';
import { StrategyBuilder } from '../../components/StrategyBuilder';
import { tradingAccount } from '../../lib/trading-account';
import { OrderCost } from '../../components/OrderCost';
import { marketOrder, orderPrices, OrderTypeFields } from '../../components/OrderType';

/** Shown until the full list arrives from the server. */
const INDEX_UNDERLYINGS = ['NIFTY', 'BANKNIFTY', 'FINNIFTY', 'MIDCPNIFTY'];

function fmt2(n: number): string {
  return n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function fmtOi(n: number): string {
  if (n >= 10_000_000) return `${(n / 10_000_000).toFixed(2)}Cr`;
  if (n >= 100_000) return `${(n / 100_000).toFixed(1)}L`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

interface QuickTradeTarget {
  strike: number;
  optionType: OptionType;
  side: SetupDirection;
  ltp: number;
}

/** Premium move since the previous close, under the price; nothing when the chain does not give it. */
function DayChange({ percent }: { percent?: number }) {
  if (percent === undefined) return null;
  return (
    <div style={{ fontSize: '0.6875rem', color: percent < 0 ? 'var(--bearish)' : 'var(--bullish)' }}>
      {percent > 0 ? '+' : ''}{percent.toFixed(2)}%
    </div>
  );
}

export default function OptionsPage() {
  const [underlying, setUnderlying] = useState('NIFTY');
  const [underlyings, setUnderlyings] = useState(INDEX_UNDERLYINGS);
  const [chain, setChain] = useState<OptionChainSnapshotDto | null>(null);
  const [expiries, setExpiries] = useState<string[]>([]);
  const [expiry, setExpiry] = useState<string | undefined>(undefined);
  const [strikeCount, setStrikeCount] = useState(10);
  const [sideFilter, setSideFilter] = useState<'ALL' | 'CE' | 'PE'>('ALL');
  const [strikeSearch, setStrikeSearch] = useState('');
  const [error, setError] = useState<string | null>(null);

  const [tradeModal, setTradeModal] = useState<QuickTradeTarget | null>(null);
  const [lots, setLots] = useState(1);
  const [stop, setStop] = useState('');
  const [target, setTarget] = useState('');
  const [product, setProduct] = useState<'NRML' | 'MIS'>('NRML');
  const [orderStatus, setOrderStatus] = useState<string | null>(null);
  const [orderError, setOrderError] = useState<string | null>(null);
  const [placingOrder, setPlacingOrder] = useState(false);

  // Other pages link here with ?symbol=.
  useEffect(() => {
    const symbol = new URLSearchParams(window.location.search).get('symbol')?.toUpperCase();
    if (symbol) setUnderlying(symbol);
  }, []);

  useEffect(() => {
    apiClient.getOptionUnderlyings().then((r) => setUnderlyings(r.data)).catch(() => {});
    apiClient.getPreferences().then((r) => setProduct(r.data.defaultProduct)).catch(() => {});
  }, []);

  useEffect(() => {
    // A late answer for the previous underlying must not replace this one's expiries.
    let alive = true;
    setExpiry(undefined);
    apiClient
      .getOptionContracts(underlying)
      .then((res) => {
        if (!alive) return;
        setExpiries(res.data.expiries);
        setExpiry(res.data.expiries[0]);
      })
      .catch((err) => alive && setError((err as Error).message));
    return () => {
      alive = false;
    };
  }, [underlying]);

  useEffect(() => {
    if (!expiry) return;
    let alive = true;
    setError(null);
    const load = () =>
      apiClient
        .getOptionChain(underlying, expiry, strikeCount)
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
  }, [underlying, expiry, strikeCount]);

  const atmStrike = useMemo(() => {
    if (!chain || chain.strikes.length === 0) return 0;
    return chain.strikes.reduce(
      (best, row) => (Math.abs(row.strike - chain.spotPrice) < Math.abs(best - chain.spotPrice) ? row.strike : best),
      chain.strikes[0].strike,
    );
  }, [chain]);

  const visibleStrikes = useMemo(() => {
    if (!chain) return [];
    const { strike } = parseChainFilter(strikeSearch);
    return chain.strikes.filter((r) => String(r.strike).includes(strike));
  }, [chain, strikeSearch]);
  // A side typed into the filter wins over the All/CE/PE buttons.
  const shownSide = parseChainFilter(strikeSearch).side ?? sideFilter;

  const lotSize = chain?.lotSize ?? (underlying === 'NIFTY' ? 65 : underlying === 'BANKNIFTY' ? 30 : underlying === 'FINNIFTY' ? 60 : 1);

  const [terms, setTerms] = useState(marketOrder);
  const prices = tradeModal ? orderPrices(terms, tradeModal.ltp) : null;

  /** Opens the ticket with a suggested stop-loss and target for a buy; both can be changed or cleared. */
  function openTicket(t: QuickTradeTarget) {
    setLots(1);
    setTerms(marketOrder);
    setStop(String(Math.max(0.5, Math.round(t.ltp * 0.7 * 100) / 100)));
    setTarget(String(Math.round(t.ltp * 1.45 * 100) / 100));
    setOrderError(null);
    setTradeModal(t);
  }

  async function onPlaceQuickOrder() {
    if (!tradeModal || !chain || !prices) return;
    setPlacingOrder(true);
    setOrderError(null);
    setOrderStatus(null);
    try {
      const account = await tradingAccount();
      const expiryCompact = chain.expiry.replace(/-/g, '');
      const contractSym = `${chain.underlying}-${expiryCompact}-${tradeModal.strike}-${tradeModal.optionType}`;
      const qty = Math.max(1, lots) * lotSize;
      const buying = tradeModal.side === SetupDirection.BUY;
      const res = await apiClient.submitPaperOrder({
        accountId: account.id,
        symbol: contractSym,
        side: tradeModal.side,
        ...prices,
        quantity: qty,
        stopLoss: buying && Number(stop) > 0 ? Number(stop) : undefined,
        targetPrice: buying && Number(target) > 0 ? Number(target) : undefined,
        trailingSl: buying && Number(stop) > 0,
        product,
        clientOrderId: `oc-${contractSym}-${Date.now()}`,
      });
      setOrderStatus(`Paper order ${res.data.status}: ${tradeModal.side} ${contractSym} x${qty} @ ₹${fmt2(res.data.fillPrice ?? prices.requestedPrice)} in ${account.name}.`);
      setTradeModal(null);
    } catch (err) {
      setOrderError((err as Error).message);
    } finally {
      setPlacingOrder(false);
    }
  }

  return (
    <div style={{ display: 'grid', gap: 20 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginBottom: 4 }}>Home &rsaquo; Option chain</div>
          <h1 style={{ margin: 0, fontSize: '1.75rem', fontWeight: 500 }}>Option chain</h1>
        </div>
        <Link
          href={`/chart/${encodeURIComponent(underlying)}`}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            height: 32,
            padding: '0 12px',
            borderRadius: 8,
            border: '1px solid var(--border-subtle)',
            backgroundColor: 'var(--bg-elevated)',
            color: 'var(--text-primary)',
            fontSize: '0.8125rem',
            textDecoration: 'none',
          }}
        >
          {underlying} Chart <ArrowUpRight size={14} strokeWidth={1.5} />
        </Link>
      </div>

      <Card
        title="Option Chain & Greeks"
        subtitle={
          chain
            ? `${chain.underlying} · Spot ₹${fmt2(chain.spotPrice)} · ATM ${atmStrike} · PCR ${chain.pcr} · Lot ${lotSize} · Max Pain ${chain.maxPain}`
            : 'Loading live option chain'
        }
      >
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 12 }}>
          <select
            value={underlying}
            onChange={(e) => setUnderlying(e.target.value)}
            style={{
              height: 36,
              padding: '0 12px',
              borderRadius: 8,
              backgroundColor: 'var(--bg-elevated)',
              color: 'var(--text-primary)',
              border: '1px solid var(--border-subtle)',
              fontSize: '0.875rem',
            }}
          >
            {underlyings.map((sym) => (
              <option key={sym} value={sym}>{sym}</option>
            ))}
          </select>

          <select
            value={expiry ?? ''}
            onChange={(e) => setExpiry(e.target.value)}
            style={{
              height: 36,
              padding: '0 12px',
              borderRadius: 8,
              backgroundColor: 'var(--bg-elevated)',
              color: 'var(--text-primary)',
              border: '1px solid var(--border-subtle)',
              fontSize: '0.875rem',
            }}
          >
            {expiries.map((x) => (
              <option key={x} value={x}>Exp {x}</option>
            ))}
          </select>

          <select
            value={strikeCount}
            onChange={(e) => setStrikeCount(Number(e.target.value))}
            style={{
              height: 36,
              padding: '0 12px',
              borderRadius: 8,
              backgroundColor: 'var(--bg-elevated)',
              color: 'var(--text-primary)',
              border: '1px solid var(--border-subtle)',
              fontSize: '0.875rem',
            }}
          >
            {[5, 10, 15, 20].map((n) => (
              <option key={n} value={n}>±{n} strikes</option>
            ))}
          </select>

          <input
            type="text"
            placeholder="Strike or CE/PE"
            value={strikeSearch}
            onChange={(e) => setStrikeSearch(e.target.value)}
            style={{
              height: 36,
              width: 140,
              padding: '0 12px',
              borderRadius: 8,
              backgroundColor: 'var(--bg-elevated)',
              color: 'var(--text-primary)',
              border: '1px solid var(--border-subtle)',
              fontSize: '0.875rem',
            }}
          />

          <div style={{ display: 'flex', gap: 4 }}>
            {(['ALL', 'CE', 'PE'] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setSideFilter(f)}
                style={{
                  height: 36,
                  padding: '0 12px',
                  borderRadius: 8,
                  border: `1px solid ${sideFilter === f ? 'var(--border-strong)' : 'var(--border-subtle)'}`,
                  backgroundColor: sideFilter === f ? 'var(--bg-elevated)' : 'transparent',
                  color: sideFilter === f ? 'var(--text-primary)' : 'var(--text-secondary)',
                  fontWeight: sideFilter === f ? 500 : 400,
                  fontSize: '0.8125rem',
                }}
              >
                {f === 'ALL' ? 'All (CE & PE)' : f}
              </button>
            ))}
          </div>

          <Link
            href={`/chart/${encodeURIComponent(underlying)}`}
            style={{
              marginLeft: 'auto',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
              height: 36,
              padding: '0 12px',
              borderRadius: 8,
              border: '1px solid var(--border-subtle)',
              color: 'var(--text-secondary)',
              textDecoration: 'none',
              fontSize: '0.8125rem',
            }}
          >
            {underlying} Chart
            <ArrowUpRight size={14} strokeWidth={1.5} />
          </Link>
        </div>

        {orderStatus && (
          <div style={{ marginBottom: 12, padding: '8px 12px', borderRadius: 8, border: '1px solid var(--bullish)', color: 'var(--bullish)', fontSize: '0.8125rem' }}>
            {orderStatus}
          </div>
        )}

        {chain && !isLiveChain(chain.source) && (
          <div style={{ marginBottom: 12, padding: '10px 12px', borderRadius: 8, border: '1px solid var(--warning)', color: 'var(--warning)', fontSize: '0.875rem' }}>
            These option prices, OI and Greeks are model-derived from the spot level ({chain.source}).
          </div>
        )}
        {isLiveChain(chain?.source) && (
          <div style={{ marginBottom: 12, padding: '8px 12px', borderRadius: 8, border: '1px solid var(--border-subtle)', backgroundColor: 'var(--bg-elevated)', color: 'var(--bullish)', fontSize: '0.8125rem', display: 'flex', alignItems: 'center', gap: 8 }}>
            <span className="live-dot" />
            <span>{chain?.source === 'UPSTOX_LIVE_OPTION_CHAIN' ? 'Upstox' : 'NSE'} Live Option Chain · Refreshes every 3s · Click any LTP or Buy/Sell to paper trade</span>
          </div>
        )}

        {chain && (
          <div style={{ marginBottom: 16 }}>
            <OiChart
              rows={chain.strikes.map((r) => ({ strike: r.strike, ceOi: r.ce?.oi ?? 0, peOi: r.pe?.oi ?? 0 }))}
              spot={chain.spotPrice}
              maxPain={chain.maxPain}
            />
          </div>
        )}

        {chain?.analytics && (
          <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', marginBottom: 16 }} className="tabular-nums">
            <div style={{ padding: 12, borderRadius: 8, backgroundColor: 'var(--bg-elevated)', border: '1px solid var(--border-subtle)' }}>
              <div style={{ color: 'var(--bullish)', fontWeight: 500, fontSize: '0.75rem' }}>Support (Max PE OI)</div>
              <div style={{ marginTop: 4 }}>S1: {chain.analytics.support[0]} · S2: {chain.analytics.support[1]}</div>
            </div>
            <div style={{ padding: 12, borderRadius: 8, backgroundColor: 'var(--bg-elevated)', border: '1px solid var(--border-subtle)' }}>
              <div style={{ color: 'var(--bearish)', fontWeight: 500, fontSize: '0.75rem' }}>Resistance (Max CE OI)</div>
              <div style={{ marginTop: 4 }}>R1: {chain.analytics.resistance[0]} · R2: {chain.analytics.resistance[1]}</div>
            </div>
            <div style={{ padding: 12, borderRadius: 8, backgroundColor: 'var(--bg-elevated)', border: '1px solid var(--border-subtle)' }}>
              <div style={{ color: 'var(--text-secondary)', fontWeight: 500, fontSize: '0.75rem' }}>Max Pain · PCR</div>
              <div style={{ fontSize: '1.25rem', fontWeight: 500, marginTop: 2 }}>{chain.maxPain} · PCR {chain.pcr}</div>
            </div>
          </div>
        )}

        {error && <ErrorState message={error} />}
        {!chain && !error && <LoadingState label="Loading option chain" />}

        {chain && (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8125rem' }} className="tabular-nums">
              <thead>
                <tr style={{ borderBottom: '1px solid var(--border-strong)', color: 'var(--text-secondary)' }}>
                  {shownSide !== 'PE' && (
                    <>
                      <th style={{ padding: 8, textAlign: 'left', fontWeight: 500 }}>CE OI (CHG)</th>
                      <th style={{ padding: 8, textAlign: 'right', fontWeight: 500 }}>IV</th>
                      <th style={{ padding: 8, textAlign: 'right', fontWeight: 500 }}>Δ</th>
                      <th style={{ padding: 8, textAlign: 'right', fontWeight: 500 }}>CE LTP</th>
                      <th style={{ padding: 8, textAlign: 'center', fontWeight: 500 }}>Trade</th>
                    </>
                  )}
                  <th style={{ padding: 8, textAlign: 'center', fontWeight: 500, backgroundColor: 'var(--bg-elevated)' }}>STRIKE</th>
                  {shownSide !== 'CE' && (
                    <>
                      <th style={{ padding: 8, textAlign: 'center', fontWeight: 500 }}>Trade</th>
                      <th style={{ padding: 8, textAlign: 'left', fontWeight: 500 }}>PE LTP</th>
                      <th style={{ padding: 8, textAlign: 'left', fontWeight: 500 }}>Δ</th>
                      <th style={{ padding: 8, textAlign: 'left', fontWeight: 500 }}>IV</th>
                      <th style={{ padding: 8, textAlign: 'right', fontWeight: 500 }}>PE OI (CHG)</th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody>
                {visibleStrikes.map((row) => {
                  const isAtm = row.strike === atmStrike;
                  const ceItm = row.strike < chain.spotPrice;
                  const peItm = row.strike > chain.spotPrice;
                  return (
                    <tr
                      key={row.strike}
                      style={{
                        borderBottom: '1px solid var(--border-subtle)',
                        backgroundColor: isAtm ? 'var(--bg-elevated)' : 'transparent',
                      }}
                    >
                      {shownSide !== 'PE' && (
                        <>
                          <td style={{ padding: 8, backgroundColor: ceItm && !isAtm ? 'rgba(237,237,237,0.02)' : undefined }}>
                            {row.ce ? (
                              <span>
                                {fmtOi(row.ce.oi)}{' '}
                                <span style={{ color: row.ce.changeInOi >= 0 ? 'var(--bullish)' : 'var(--bearish)', fontSize: '0.75rem' }}>
                                  ({row.ce.changeInOi >= 0 ? '+' : ''}{fmtOi(row.ce.changeInOi)})
                                </span>
                              </span>
                            ) : '—'}
                          </td>
                          <td style={{ padding: 8, textAlign: 'right', color: 'var(--text-secondary)' }}>
                            {row.ce?.iv ? `${row.ce.iv.toFixed(1)}%` : '—'}
                          </td>
                          <td style={{ padding: 8, textAlign: 'right', color: 'var(--text-secondary)' }}>
                            {row.ce?.greeks.delta.toFixed(2) ?? '—'}
                          </td>
                          <td style={{ padding: 8, textAlign: 'right' }}>
                            {row.ce ? (
                              <button
                                type="button"
                                onClick={() => openTicket({ strike: row.strike, optionType: OptionType.CE, side: SetupDirection.BUY, ltp: row.ce!.ltp })}
                                style={{ background: 'none', border: 'none', color: 'var(--bullish)', fontWeight: 500, padding: 0 }}
                              >
                                ₹{fmt2(row.ce.ltp)}
                              </button>
                            ) : '—'}
                            <DayChange percent={row.ce?.changePercent} />
                            {row.ce && isLiveChain(chain?.source) && (
                              <Link
                                href={`/chart/option?contract=${chain.underlying}-${chain.expiry.slice(0, 10).replace(/-/g, '')}-${row.strike}-CE`}
                                aria-label={`Chart of ${row.strike} CE`}
                                title="Premium chart"
                                style={{ marginLeft: 6, color: 'var(--text-secondary)', verticalAlign: 'middle' }}
                              >
                                <LineChart size={13} />
                              </Link>
                            )}
                          </td>
                          <td style={{ padding: 8, textAlign: 'center', whiteSpace: 'nowrap' }}>
                            {row.ce && (
                              <span style={{ display: 'inline-flex', gap: 4 }}>
                                <button
                                  type="button"
                                  onClick={() => openTicket({ strike: row.strike, optionType: OptionType.CE, side: SetupDirection.BUY, ltp: row.ce!.ltp })}
                                  style={{ padding: '2px 6px', borderRadius: 4, border: '1px solid var(--border-subtle)', backgroundColor: 'rgba(76,195,138,0.12)', color: 'var(--bullish)', fontSize: '0.75rem' }}
                                >
                                  B
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openTicket({ strike: row.strike, optionType: OptionType.CE, side: SetupDirection.SELL, ltp: row.ce!.ltp })}
                                  style={{ padding: '2px 6px', borderRadius: 4, border: '1px solid var(--border-subtle)', backgroundColor: 'rgba(229,72,77,0.12)', color: 'var(--bearish)', fontSize: '0.75rem' }}
                                >
                                  S
                                </button>
                              </span>
                            )}
                          </td>
                        </>
                      )}

                      <td style={{ padding: 8, textAlign: 'center', fontWeight: 500, backgroundColor: 'var(--bg-elevated)', color: isAtm ? 'var(--bullish)' : 'var(--text-primary)' }}>
                        {row.strike}{isAtm ? ' · ATM' : ''}
                      </td>

                      {shownSide !== 'CE' && (
                        <>
                          <td style={{ padding: 8, textAlign: 'center', whiteSpace: 'nowrap' }}>
                            {row.pe && (
                              <span style={{ display: 'inline-flex', gap: 4 }}>
                                <button
                                  type="button"
                                  onClick={() => openTicket({ strike: row.strike, optionType: OptionType.PE, side: SetupDirection.BUY, ltp: row.pe!.ltp })}
                                  style={{ padding: '2px 6px', borderRadius: 4, border: '1px solid var(--border-subtle)', backgroundColor: 'rgba(76,195,138,0.12)', color: 'var(--bullish)', fontSize: '0.75rem' }}
                                >
                                  B
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openTicket({ strike: row.strike, optionType: OptionType.PE, side: SetupDirection.SELL, ltp: row.pe!.ltp })}
                                  style={{ padding: '2px 6px', borderRadius: 4, border: '1px solid var(--border-subtle)', backgroundColor: 'rgba(229,72,77,0.12)', color: 'var(--bearish)', fontSize: '0.75rem' }}
                                >
                                  S
                                </button>
                              </span>
                            )}
                          </td>
                          <td style={{ padding: 8 }}>
                            {row.pe ? (
                              <button
                                type="button"
                                onClick={() => openTicket({ strike: row.strike, optionType: OptionType.PE, side: SetupDirection.BUY, ltp: row.pe!.ltp })}
                                style={{ background: 'none', border: 'none', color: 'var(--bearish)', fontWeight: 500, padding: 0 }}
                              >
                                ₹{fmt2(row.pe.ltp)}
                              </button>
                            ) : '—'}
                            <DayChange percent={row.pe?.changePercent} />
                            {row.pe && isLiveChain(chain?.source) && (
                              <Link
                                href={`/chart/option?contract=${chain.underlying}-${chain.expiry.slice(0, 10).replace(/-/g, '')}-${row.strike}-PE`}
                                aria-label={`Chart of ${row.strike} PE`}
                                title="Premium chart"
                                style={{ marginLeft: 6, color: 'var(--text-secondary)', verticalAlign: 'middle' }}
                              >
                                <LineChart size={13} />
                              </Link>
                            )}
                          </td>
                          <td style={{ padding: 8, color: 'var(--text-secondary)' }}>
                            {row.pe?.greeks.delta.toFixed(2) ?? '—'}
                          </td>
                          <td style={{ padding: 8, color: 'var(--text-secondary)' }}>
                            {row.pe?.iv ? `${row.pe.iv.toFixed(1)}%` : '—'}
                          </td>
                          <td style={{ padding: 8, textAlign: 'right', backgroundColor: peItm && !isAtm ? 'rgba(237,237,237,0.02)' : undefined }}>
                            {row.pe ? (
                              <span>
                                {fmtOi(row.pe.oi)}{' '}
                                <span style={{ color: row.pe.changeInOi >= 0 ? 'var(--bullish)' : 'var(--bearish)', fontSize: '0.75rem' }}>
                                  ({row.pe.changeInOi >= 0 ? '+' : ''}{fmtOi(row.pe.changeInOi)})
                                </span>
                              </span>
                            ) : '—'}
                          </td>
                        </>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {chain && <StrategyBuilder chain={chain} />}

      {tradeModal && chain && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 50,
            backgroundColor: 'rgba(0, 0, 0, 0.72)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 16,
          }}
        >
          <div style={{ width: '100%', maxWidth: 420, maxHeight: '100%', overflowY: 'auto' }}>
            <Card
              title={`${tradeModal.side} ${chain.underlying} ${tradeModal.strike} ${tradeModal.optionType}`}
              subtitle={`Exp ${chain.expiry} · Lot ${lotSize} · Live NSE Paper Order`}
            >
              <div style={{ display: 'grid', gap: 12 }} className="tabular-nums">
                <div style={{ padding: 12, borderRadius: 8, backgroundColor: 'var(--bg-elevated)', border: '1px solid var(--border-subtle)', display: 'grid', gap: 6, fontSize: '0.8125rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: 'var(--text-secondary)' }}>Live LTP</span>
                    <span style={{ fontWeight: 500 }}>₹{fmt2(tradeModal.ltp)}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: 'var(--text-secondary)' }}>Total Qty ({lots} × {lotSize})</span>
                    <span style={{ fontWeight: 500 }}>{lots * lotSize}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: 'var(--text-secondary)' }}>Est. Value</span>
                    <span style={{ fontWeight: 500 }}>{prices ? `₹${fmt2(prices.requestedPrice * lots * lotSize)}` : '—'}</span>
                  </div>
                </div>

                <div style={{ fontSize: '0.8125rem' }}>
                  <OrderTypeFields value={terms} onChange={setTerms} />
                </div>

                <label style={{ display: 'grid', gap: 4, fontSize: '0.8125rem', color: 'var(--text-secondary)' }}>
                  <span>Lots (1 lot = {lotSize} qty)</span>
                  <input
                    type="number"
                    min={1}
                    value={lots}
                    onChange={(e) => setLots(Math.max(1, Math.floor(Number(e.target.value)) || 1))}
                    style={{
                      height: 36,
                      padding: '0 12px',
                      borderRadius: 8,
                      backgroundColor: 'var(--bg-elevated)',
                      color: 'var(--text-primary)',
                      border: '1px solid var(--border-subtle)',
                    }}
                  />
                </label>

                <div style={{ display: 'flex', gap: 8, fontSize: '0.8125rem' }}>
                  {(['MIS', 'NRML'] as const).map((p) => (
                    <button key={p} type="button" aria-pressed={product === p} onClick={() => setProduct(p)} style={{ height: 32, padding: '0 12px', borderRadius: 8, border: `1px solid ${product === p ? 'var(--border-strong)' : 'var(--border-subtle)'}`, backgroundColor: product === p ? 'var(--bg-elevated)' : 'transparent', color: product === p ? 'var(--text-primary)' : 'var(--text-secondary)' }}>
                      {p === 'MIS' ? 'Intraday (MIS)' : 'Carry forward (NRML)'}
                    </button>
                  ))}
                </div>

                {tradeModal.side === SetupDirection.BUY && (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8, fontSize: '0.8125rem', color: 'var(--text-secondary)' }}>
                    {([['Stop-loss (trails)', stop, setStop], ['Target', target, setTarget]] as const).map(([label, value, set]) => (
                      <label key={label} style={{ display: 'grid', gap: 4 }}>
                        <span>{label}</span>
                        <input type="number" value={value} onChange={(e) => set(e.target.value)} style={{ height: 36, minWidth: 0, padding: '0 12px', borderRadius: 8, backgroundColor: 'var(--bg-elevated)', color: 'var(--text-primary)', border: '1px solid var(--border-subtle)' }} />
                      </label>
                    ))}
                  </div>
                )}

                {prices && (
                  <div style={{ fontSize: '0.8125rem' }} className="tabular-nums">
                    <OrderCost symbol={`${chain.underlying}-${chain.expiry.slice(0, 10).replace(/-/g, '')}-${tradeModal.strike}-${tradeModal.optionType}`} quantity={lots * lotSize} price={prices.requestedPrice} product={product} />
                  </div>
                )}

                {orderError && <div style={{ color: 'var(--bearish)', fontSize: '0.8125rem' }}>{orderError}</div>}

                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    type="button"
                    disabled={placingOrder || !prices}
                    onClick={() => void onPlaceQuickOrder()}
                    style={{
                      height: 36,
                      padding: '0 16px',
                      borderRadius: 8,
                      border: 'none',
                      backgroundColor: '#ededed',
                      color: '#141415',
                      fontWeight: 500,
                      fontSize: '0.875rem',
                    }}
                  >
                    {placingOrder ? 'Placing...' : `Confirm ${tradeModal.side}`}
                  </button>
                  <button
                    type="button"
                    onClick={() => setTradeModal(null)}
                    style={{
                      height: 36,
                      padding: '0 16px',
                      borderRadius: 8,
                      border: '1px solid var(--border-subtle)',
                      backgroundColor: 'transparent',
                      color: 'var(--text-secondary)',
                      fontSize: '0.875rem',
                    }}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
