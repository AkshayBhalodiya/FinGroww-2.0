'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { PaperAccountDto, PaperOrderDto, PaperPositionDto, parseHoldingsCsv, PortfolioDto, PortfolioHealthDto, StressScenarioDto, StressScenarioResultDto } from '@atp/types';
import { colors } from '@atp/ui-tokens';
import { Card, ErrorState, LoadingState } from '../../components/ui/Primitives';
import { BarList, Donut, Ring } from '../../components/ui/Charts';
import { MarketSentimentCompass } from '../../components/MarketSentimentCompass';
import { apiClient } from '../../lib/api';

function fmt2(n: number): string {
  return n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export default function PortfolioPage() {
  const [holdingsTab, setHoldingsTab] = useState<'OVERVIEW' | 'OPEN' | 'CLOSED' | 'WAITING'>('OVERVIEW');
  const [paperAcc, setPaperAcc] = useState<PaperAccountDto | null>(null);
  const [paperPositions, setPaperPositions] = useState<PaperPositionDto[]>([]);
  const [paperOrders, setPaperOrders] = useState<PaperOrderDto[]>([]);
  const [portfolios, setPortfolios] = useState<PortfolioDto[]>([]);
  const [health, setHealth] = useState<PortfolioHealthDto | null>(null);
  const [name, setName] = useState('Core Equity');
  const [scenarios, setScenarios] = useState<StressScenarioDto[]>([]);
  const [stress, setStress] = useState<StressScenarioResultDto | null>(null);
  const [holdingSymbol, setHoldingSymbol] = useState('');
  const [holdingSector, setHoldingSector] = useState('');
  const [holdingQuantity, setHoldingQuantity] = useState('');
  const [averageCost, setAverageCost] = useState('');
  const [currentPrice, setCurrentPrice] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState<string | null>(null);
  const [refreshNote, setRefreshNote] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  function load() {
    setLoading(true);
    apiClient
      .listPortfolios()
      .then((res) => setPortfolios(res.data))
      .catch((err) => setError((err as Error).message))
      .finally(() => setLoading(false));
  }

  useEffect(() => {
    load();
    apiClient.listPaperAccounts().then(async (res) => {
      const savedId = typeof window !== 'undefined' ? window.localStorage.getItem('atp_active_paper_account') : null;
      const acc = res.data.find((a) => a.id === savedId) ?? res.data[0];
      if (!acc) return;
      setPaperAcc(acc);
      const [posRes, ordRes] = await Promise.all([
        apiClient.listPaperPositions(acc.id),
        apiClient.listPaperOrders(acc.id),
      ]);
      setPaperPositions(posRes.data.filter((p) => p.quantity > 0));
      setPaperOrders(ordRes.data);
    }).catch(() => {});
  }, []);

  async function onCreate(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await apiClient.createPortfolio(name);
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function onAddHolding(portfolioId: string) {
    setError(null);
    const quantity = Number(holdingQuantity);
    const cost = Number(averageCost);
    const price = Number(currentPrice);
    if (
      !holdingSymbol.trim() ||
      !holdingSector.trim() ||
      !Number.isInteger(quantity) ||
      quantity < 1 ||
      !Number.isFinite(cost) ||
      cost < 0.05 ||
      !Number.isFinite(price) ||
      price < 0.05
    ) {
      setError('Enter a symbol, sector, whole-number quantity, and valid average/current prices.');
      return;
    }

    try {
      const result = await apiClient.addHolding(portfolioId, {
        symbol: holdingSymbol.trim().toUpperCase(),
        sector: holdingSector.trim().toUpperCase(),
        quantity,
        averageCost: cost,
        currentPrice: price,
      });
      setPortfolios((current) =>
        current.map((portfolio) => portfolio.id === result.data.id ? result.data : portfolio),
      );
      setHoldingSymbol('');
      setHoldingSector('');
      setHoldingQuantity('');
      setAverageCost('');
      setCurrentPrice('');
      const h = await apiClient.getPortfolioHealth(portfolioId);
      setHealth(h.data);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function onImport(portfolioId: string, file: File) {
    setError(null);
    const note = (text: string) => setRefreshNote((n) => ({ ...n, [portfolioId]: text }));
    const { holdings, skipped, error: problem } = parseHoldingsCsv(await file.text());
    if (problem) return setError(problem);
    if (holdings.length === 0) return setError('No holdings found in that file.');
    const replaceWarning = `Add ${holdings.length} holding(s) from this file? Holdings already in the portfolio stay, so importing the same file twice doubles them.`;
    if (!window.confirm(replaceWarning)) return;
    let added = 0;
    try {
      for (const holding of holdings) {
        const res = await apiClient.addHolding(portfolioId, holding);
        added += 1;
        note(`Importing ${added} of ${holdings.length}…`);
        setPortfolios((current) => current.map((p) => (p.id === res.data.id ? res.data : p)));
      }
      note(`Added ${added} holding(s)${skipped.length ? `; could not read line(s) ${skipped.join(', ')}` : ''}. Press Refresh for current prices.`);
      setHealth((await apiClient.getPortfolioHealth(portfolioId)).data);
    } catch (err) {
      setError(`Stopped after ${added} of ${holdings.length}: ${(err as Error).message}`);
    }
  }

  async function onRefresh(portfolioId: string) {
    setError(null);
    setRefreshing(portfolioId);
    try {
      const res = await apiClient.refreshPortfolio(portfolioId);
      setPortfolios((cur) => cur.map((x) => (x.id === portfolioId ? res.data.portfolio : x)));
      setRefreshNote((n) => ({
        ...n,
        [portfolioId]: res.data.updated.length === 0
          ? 'No live quotes available right now; prices unchanged.'
          : `Updated ${res.data.updated.length} holding(s)${res.data.failed.length ? `; no quote for ${res.data.failed.join(', ')}` : ''}.`,
      }));
      const h = await apiClient.getPortfolioHealth(portfolioId);
      setHealth(h.data);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setRefreshing(null);
    }
  }

  async function onStress(portfolioId: string, scenarioCode: string) {
    setError(null);
    try {
      const res = await apiClient.runStressTest(portfolioId, { scenarioCode });
      setStress(res.data);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  useEffect(() => {
    if (portfolios.length > 0 && scenarios.length === 0) {
      apiClient
        .listStressScenarios(portfolios[0].id)
        .then((res) => setScenarios(res.data))
        .catch((err) => setError((err as Error).message));
    }
  }, [portfolios, scenarios.length]);

  const paperInvested = paperPositions.reduce((a, p) => a + p.averagePrice * p.quantity, 0);
  const paperOpenMtm = paperPositions.reduce((a, p) => a + ((p.lastPrice ?? p.averagePrice) - p.averagePrice) * p.quantity, 0);
  const paperTotalPnl = (paperAcc?.realizedPnl ?? 0) + paperOpenMtm;
  const paperTotalPct = paperAcc && paperAcc.initialBalance > 0 ? (paperTotalPnl / paperAcc.initialBalance) * 100 : 0;
  const pendingOrders = paperOrders.filter((o) => o.status === 'PENDING');
  const closedOrders = paperOrders.filter((o) => o.status === 'FILLED' && o.side === 'SELL');

  return (
    <div style={{ display: 'grid', gap: 20 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginBottom: 4 }}>Home &rsaquo; Portfolios &rsaquo; Holdings</div>
          <h1 style={{ margin: 0, fontSize: '1.75rem', fontWeight: 500 }}>Holdings</h1>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          {paperAcc && <span style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)' }}>{paperAcc.name}</span>}
          <Link href="/portfolios" style={{ height: 32, padding: '0 12px', borderRadius: 8, border: '1px solid var(--border-subtle)', backgroundColor: 'var(--bg-elevated)', color: 'var(--text-primary)', fontSize: '0.8125rem', display: 'inline-flex', alignItems: 'center', textDecoration: 'none' }}>
            + Manage Funds
          </Link>
        </div>
      </div>

      {paperAcc && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12 }} className="tabular-nums">
          <div style={{ padding: 16, borderRadius: 12, backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>Available balance</div>
            <div style={{ fontSize: '1.375rem', fontWeight: 500, marginTop: 4 }}>₹{fmt2(paperAcc.cashBalance)}</div>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Value ₹{fmt2(paperAcc.cashBalance + paperInvested + paperOpenMtm)}</div>
          </div>
          <div style={{ padding: 16, borderRadius: 12, backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>Currently invested</div>
            <div style={{ fontSize: '1.375rem', fontWeight: 500, marginTop: 4 }}>₹{fmt2(paperInvested)}</div>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{paperPositions.length} open · holdings ₹{fmt2(paperInvested + paperOpenMtm)}</div>
          </div>
          <div style={{ padding: 16, borderRadius: 12, backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>Total P&amp;L</div>
            <div style={{ fontSize: '1.375rem', fontWeight: 500, marginTop: 4, color: paperTotalPnl >= 0 ? 'var(--bullish)' : 'var(--bearish)' }}>
              {paperTotalPnl >= 0 ? '+' : ''}₹{fmt2(paperTotalPnl)}
            </div>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{paperTotalPct >= 0 ? '+' : ''}{paperTotalPct.toFixed(2)}% overall · booked ₹{fmt2(paperAcc.realizedPnl)}</div>
          </div>
          <div style={{ padding: 16, borderRadius: 12, backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>Today P&amp;L (Open MTM)</div>
            <div style={{ fontSize: '1.375rem', fontWeight: 500, marginTop: 4, color: paperOpenMtm >= 0 ? 'var(--bullish)' : 'var(--bearish)' }}>
              {paperOpenMtm >= 0 ? '+' : ''}₹{fmt2(paperOpenMtm)}
            </div>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Open P&amp;L ₹{fmt2(paperOpenMtm)} (not booked)</div>
          </div>
        </div>
      )}

      <MarketSentimentCompass />

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {([
          ['OVERVIEW', 'Holdings Overview'],
          ['OPEN', `Open Trades (${paperPositions.length})`],
          ['CLOSED', `Closed Trades (${closedOrders.length})`],
          ['WAITING', `Waiting Mode (${pendingOrders.length})`],
        ] as const).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setHoldingsTab(key)}
            style={{
              height: 34,
              padding: '0 14px',
              borderRadius: 8,
              border: `1px solid ${holdingsTab === key ? 'var(--border-strong)' : 'var(--border-subtle)'}`,
              backgroundColor: holdingsTab === key ? 'var(--bg-elevated)' : 'transparent',
              color: holdingsTab === key ? 'var(--text-primary)' : 'var(--text-secondary)',
              fontSize: '0.8125rem',
            }}
          >
            {label}
          </button>
        ))}
      </div>

      {holdingsTab === 'OPEN' && (
        <Card title={`Open Trades (${paperPositions.length})`} subtitle={paperAcc?.name ?? 'Paper portfolio'}>
          {paperPositions.length === 0 ? (
            <div style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)' }}>
              Nothing held right now. <Link href="/markets" style={{ color: '#60a5fa' }}>Buy something in Markets</Link>, or check Waiting Mode.
            </div>
          ) : (
            <div style={{ display: 'grid', gap: 8 }} className="tabular-nums">
              {paperPositions.map((pos) => (
                <div key={pos.symbol} style={{ display: 'flex', justifyContent: 'space-between', padding: 10, borderRadius: 8, backgroundColor: 'var(--bg-elevated)', fontSize: '0.8125rem' }}>
                  <span><strong style={{ fontWeight: 500 }}>{pos.symbol}</strong> · Qty {pos.quantity} @ ₹{fmt2(pos.averagePrice)}</span>
                  <span>LTP ₹{fmt2(pos.lastPrice ?? pos.averagePrice)}</span>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {holdingsTab === 'CLOSED' && (
        <Card title={`Closed Trades (${closedOrders.length})`} subtitle="Executed exits">
          {closedOrders.length === 0 ? (
            <div style={{ fontSize: '0.8125rem', color: 'var(--text-muted)' }}>No closed trades yet.</div>
          ) : (
            <div style={{ display: 'grid', gap: 8 }} className="tabular-nums">
              {closedOrders.slice(0, 20).map((o) => (
                <div key={o.id} style={{ display: 'flex', justifyContent: 'space-between', padding: 10, borderRadius: 8, backgroundColor: 'var(--bg-elevated)', fontSize: '0.8125rem' }}>
                  <span><strong style={{ fontWeight: 500 }}>{o.symbol}</strong> · Qty {o.quantity}</span>
                  <span>Exit ₹{fmt2(o.fillPrice ?? o.requestedPrice)}</span>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {holdingsTab === 'WAITING' && (
        <Card title={`Waiting Mode (${pendingOrders.length})`} subtitle="Pending limit & trigger orders">
          {pendingOrders.length === 0 ? (
            <div style={{ fontSize: '0.8125rem', color: 'var(--text-muted)' }}>No orders currently waiting for trigger.</div>
          ) : (
            <div style={{ display: 'grid', gap: 8 }} className="tabular-nums">
              {pendingOrders.map((o) => (
                <div key={o.id} style={{ display: 'flex', justifyContent: 'space-between', padding: 10, borderRadius: 8, backgroundColor: 'var(--bg-elevated)', fontSize: '0.8125rem' }}>
                  <span><strong style={{ fontWeight: 500 }}>{o.symbol}</strong> · {o.side} x{o.quantity}</span>
                  <span>Limit ₹{fmt2(o.requestedPrice)}</span>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {holdingsTab === 'OVERVIEW' && (
        <>
      <Card title="Portfolio Intelligence" subtitle="Holdings, diversification score, and concentration checks">
        <div style={{ padding: 12, borderRadius: 10, backgroundColor: 'rgba(251, 191, 36, 0.12)', border: `1px solid ${colors.warning}`, color: colors.textSecondary, marginBottom: 14 }}>
          Prices come from your entries until you press Refresh, which re-prices holdings from the market-data provider (if available).
        </div>
        {error && <ErrorState message={error} />}
        <form onSubmit={onCreate} style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
          <input value={name} onChange={(e) => setName(e.target.value)} style={{ padding: 8, borderRadius: 6, backgroundColor: colors.bgElevated, color: colors.textPrimary, border: `1px solid ${colors.borderSubtle}` }} />
          <button type="submit" style={{ padding: '8px 14px', borderRadius: 6, border: 'none', backgroundColor: colors.brandPrimary, color: '#fff', fontWeight: 600 }}>
            Create Portfolio
          </button>
        </form>
        {loading && <LoadingState label="Loading portfolios..." />}
        {portfolios.map((p) => (
          <div key={p.id} style={{ padding: 14, borderRadius: 10, backgroundColor: colors.bgElevated, border: `1px solid ${colors.borderSubtle}`, marginBottom: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong>{p.name} — ₹{p.totalValue.toLocaleString('en-IN')}</strong>
              <button
                onClick={() => void onRefresh(p.id)}
                disabled={refreshing === p.id}
                style={{ padding: '6px 12px', borderRadius: 6, border: `1px solid ${colors.warning}`, background: 'transparent', color: colors.warning, cursor: 'pointer', fontWeight: 600 }}
              >
                {refreshing === p.id ? 'Refreshing…' : '⟳ Refresh'}
              </button>
            </div>
            <div className="tabular-nums" style={{ display: 'flex', gap: 18, flexWrap: 'wrap', margin: '8px 0', fontSize: '0.86rem' }}>
              <span>Invested: <strong>₹{(p.totalInvested ?? 0).toLocaleString('en-IN')}</strong></span>
              <span style={{ color: p.totalUnrealizedPnl >= 0 ? colors.bullish : colors.bearish }}>
                Total P&L: <strong>₹{p.totalUnrealizedPnl.toLocaleString('en-IN')} ({p.totalPnlPercent ?? 0}%)</strong>
              </span>
              <span style={{ color: (p.dayReturn ?? 0) >= 0 ? colors.bullish : colors.bearish }}>
                1 day return: <strong>₹{p.dayReturn ?? 0} ({p.dayReturnPercent ?? 0}%)</strong>
              </span>
            </div>
            {p.pricesStale && p.holdings.length > 0 && (
              <div style={{ color: colors.bearish, fontSize: '0.82rem', marginBottom: 6 }}>
                Holdings outdated{p.pricesAsOf ? ` (last updated ${new Date(p.pricesAsOf).toLocaleString()})` : ''}. Press Refresh.
              </div>
            )}
            {refreshNote[p.id] && <div style={{ color: colors.textSecondary, fontSize: '0.8rem', marginBottom: 6 }}>{refreshNote[p.id]}</div>}
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void onAddHolding(p.id);
              }}
              style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 12 }}
            >
              <input aria-label="Holding symbol" value={holdingSymbol} onChange={(event) => setHoldingSymbol(event.target.value)} placeholder="Symbol" required style={{ padding: 8, borderRadius: 6, backgroundColor: colors.bgSurface, color: colors.textPrimary, border: `1px solid ${colors.borderSubtle}` }} />
              <input aria-label="Holding sector" value={holdingSector} onChange={(event) => setHoldingSector(event.target.value)} placeholder="Sector" required style={{ padding: 8, borderRadius: 6, backgroundColor: colors.bgSurface, color: colors.textPrimary, border: `1px solid ${colors.borderSubtle}` }} />
              <input aria-label="Holding quantity" type="number" min={1} step={1} value={holdingQuantity} onChange={(event) => setHoldingQuantity(event.target.value)} placeholder="Quantity" required style={{ width: 110, padding: 8, borderRadius: 6, backgroundColor: colors.bgSurface, color: colors.textPrimary, border: `1px solid ${colors.borderSubtle}` }} />
              <input aria-label="Average cost" type="number" min={0.05} step="0.05" value={averageCost} onChange={(event) => setAverageCost(event.target.value)} placeholder="Avg cost ₹" required style={{ width: 130, padding: 8, borderRadius: 6, backgroundColor: colors.bgSurface, color: colors.textPrimary, border: `1px solid ${colors.borderSubtle}` }} />
              <input aria-label="Current price" type="number" min={0.05} step="0.05" value={currentPrice} onChange={(event) => setCurrentPrice(event.target.value)} placeholder="Current price ₹" required style={{ width: 140, padding: 8, borderRadius: 6, backgroundColor: colors.bgSurface, color: colors.textPrimary, border: `1px solid ${colors.borderSubtle}` }} />
              <button type="submit" style={{ padding: '8px 12px', borderRadius: 6, border: 'none', backgroundColor: colors.brandPrimary, color: '#fff', fontWeight: 600 }}>
                Add holding
              </button>
            </form>
            <label style={{ display: 'inline-flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginTop: 10, fontSize: '0.8125rem', color: colors.textSecondary }}>
              Import broker CSV
              <input
                type="file"
                accept=".csv,text/csv"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = '';
                  if (file) void onImport(p.id, file);
                }}
              />
            </label>
            {p.holdings.length > 0 && (
              <div style={{ display: 'grid', gap: 28, gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', margin: '18px 0' }}>
                <div>
                  <div style={{ fontSize: '0.82rem', fontWeight: 500, color: colors.textSecondary, marginBottom: 10 }}>Allocation by sector</div>
                  <Donut
                    centerLabel="Value"
                    centerValue={'₹' + Math.round(p.totalValue).toLocaleString('en-IN')}
                    format={(v) => '₹' + Math.round(v).toLocaleString('en-IN')}
                    slices={Object.entries(
                      p.holdings.reduce<Record<string, number>>((acc, h) => ({ ...acc, [h.sector]: (acc[h.sector] ?? 0) + h.marketValue }), {}),
                    ).map(([label, value]) => ({ label, value }))}
                  />
                </div>
                <div>
                  <div style={{ fontSize: '0.82rem', fontWeight: 500, color: colors.textSecondary, marginBottom: 10 }}>Unrealised P&amp;L by holding</div>
                  <BarList
                    diverging
                    format={(v) => (v >= 0 ? '+' : '−') + '₹' + Math.abs(Math.round(v)).toLocaleString('en-IN')}
                    rows={[...p.holdings].sort((a, b) => b.unrealizedPnl - a.unrealizedPnl).map((h) => ({ label: h.symbol, value: h.unrealizedPnl }))}
                  />
                </div>
              </div>
            )}
            {p.holdings.map((holding) => (
              <div key={holding.symbol} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', padding: '9px 0', borderBottom: `1px solid ${colors.borderSubtle}`, fontSize: '0.84rem' }}>
                <strong>{holding.symbol} · {holding.quantity}</strong>
                <span>₹{holding.currentPrice} · P&L ₹{holding.unrealizedPnl}</span>
              </div>
            ))}
            {scenarios.length > 0 && (
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 10 }}>
                {scenarios.map((sc) => (
                  <button
                    key={sc.code}
                    title={sc.description}
                    onClick={() => onStress(p.id, sc.code)}
                    style={{ padding: '4px 10px', borderRadius: 6, border: `1px solid ${colors.borderSubtle}`, backgroundColor: 'transparent', color: colors.textPrimary, cursor: 'pointer', fontSize: '0.8rem' }}
                  >
                    Stress: {sc.name}
                  </button>
                ))}
              </div>
            )}
          </div>
        ))}
      </Card>

      {stress && (
        <Card title={`Stress Test: ${stress.scenario}`} subtitle={stress.note}>
          <div>Current: <strong>₹{stress.currentValue}</strong> → Projected: <strong>₹{stress.projectedValue}</strong></div>
          <div style={{ color: stress.projectedImpact < 0 ? colors.bearish : colors.bullish }}>
            Impact: ₹{stress.projectedImpact} ({stress.projectedImpactPercent}%)
          </div>
        </Card>
      )}

      {health && (
        <Card title="Portfolio Health Report" subtitle={`${health.label ?? ''} · Score ${health.score ?? '-'}/10 · Diversification ${health.diversificationScore}/100`}>
          <div style={{ display: 'flex', gap: 24, alignItems: 'center', flexWrap: 'wrap', marginBottom: 8 }}>
            <Ring value={health.score ?? 0} max={10} display={String(health.score ?? '-')} label="HEALTH /10" color={(health.score ?? 0) >= 7 ? colors.bullish : (health.score ?? 0) >= 4 ? colors.warning : colors.bearish} />
            <Ring value={health.diversificationScore} max={100} display={String(health.diversificationScore)} label="DIVERSIFICATION" />
            <Ring value={health.topHoldingWeightPercent} max={100} display={health.topHoldingWeightPercent + '%'} label="TOP HOLDING" color={health.topHoldingWeightPercent > 40 ? colors.bearish : colors.info} />
          </div>
          <div>Top Holding Weight: <strong>{health.topHoldingWeightPercent}%</strong></div>
          {health.warnings.map((w, i) => (
            <div key={i} style={{ color: colors.warning, marginTop: 4 }}>{w}</div>
          ))}
        </Card>
      )}

      <Card title="Mutual funds & IPOs" subtitle="Sample data, clearly labelled">
        <a href="/mutual-funds" style={{ color: colors.warning, marginRight: 16 }}>Mutual funds →</a>
        <a href="/ipo" style={{ color: colors.warning }}>IPOs →</a>
      </Card>
        </>
      )}
    </div>
  );
}
