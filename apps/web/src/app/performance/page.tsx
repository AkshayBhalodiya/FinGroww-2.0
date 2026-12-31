'use client';

import { useEffect, useState } from 'react';
import type { PaperAccountDto, PaperClosedTradeDto } from '@atp/types';
import { Card, ErrorState, LoadingState } from '../../components/ui/Primitives';
import { apiClient } from '../../lib/api';
import { Period, byClose, byEntryHour, byWeek, groupTrades, inPeriod, stats } from '../../lib/performance';

const ALL = 'ALL';
const PERIODS: Array<[Period, string]> = [['TODAY', 'Today'], ['7D', '7 days'], ['30D', '30 days'], ['ALL', 'All time']];

const fmt2 = (n: number) => n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const money = (n: number) => `${n < 0 ? '-' : ''}₹${fmt2(Math.abs(n))}`;
const signed = (n: number) => `${n > 0 ? '+' : ''}${money(n)}`;
const tone = (n: number) => (n > 0 ? 'var(--bullish)' : n < 0 ? 'var(--bearish)' : 'var(--text-primary)');
const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
const day = (date: string) => new Date(`${date}T12:00:00+05:30`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: '2-digit' });
const held = (minutes: number) => (minutes < 60 ? `${minutes}m` : minutes < 1440 ? `${Math.floor(minutes / 60)}h ${minutes % 60}m` : `${Math.round(minutes / 1440)}d`);
const roi = (t: PaperClosedTradeDto) => (t.invested > 0 ? (t.netPnl / t.invested) * 100 : 0);

const chip = (on: boolean) => ({ height: 32, padding: '0 12px', borderRadius: 8, border: `1px solid ${on ? 'var(--border-strong)' : 'var(--border-subtle)'}`, backgroundColor: on ? 'var(--bg-elevated)' : 'transparent', color: on ? 'var(--text-primary)' : 'var(--text-secondary)', fontSize: '0.8125rem' }) as const;
const row = { display: 'flex', justifyContent: 'space-between', gap: 8, padding: '6px 10px', borderRadius: 6, backgroundColor: 'var(--bg-elevated)', fontSize: '0.8125rem' } as const;
const table = { width: '100%', borderCollapse: 'collapse', fontSize: '0.8125rem', whiteSpace: 'nowrap' } as const;
const th = (right = true) => ({ padding: 8, fontWeight: 500, textAlign: right ? 'right' : 'left' }) as const;
const td = (right = true) => ({ padding: 8, textAlign: right ? 'right' : 'left' }) as const;
const headRow = { borderBottom: '1px solid var(--border-subtle)', color: 'var(--text-secondary)' } as const;
const bodyRow = { borderBottom: '1px solid var(--border-subtle)' } as const;

const tradeCount = (n: number) => `${n} ${n === 1 ? 'trade' : 'trades'}`;

function Tile({ label, value, note, color }: { label: string; value: string; note?: string; color?: string }) {
  return (
    <div style={{ padding: 16, borderRadius: 12, backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}>
      <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>{label}</div>
      <div style={{ fontSize: '1.25rem', fontWeight: 500, marginTop: 4, color }}>{value}</div>
      {note && <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{note}</div>}
    </div>
  );
}

/** Running net result after each closed trade, against a zero line. */
function Curve({ points }: { points: ReturnType<typeof stats>['curve'] }) {
  const all = [{ total: 0 }, ...points];
  const min = Math.min(...all.map((p) => p.total));
  const span = Math.max(1, Math.max(...all.map((p) => p.total)) - min);
  const x = (i: number) => (i / (all.length - 1)) * 600;
  const y = (v: number) => 150 - ((v - min) / span) * 140;
  const last = all[all.length - 1].total;
  return (
    <svg viewBox="-6 0 612 160" style={{ width: '100%', maxHeight: 220 }} role="img" aria-label={`Running net result ending at ${signed(last)}`}>
      <line x1="0" x2="600" y1={y(0)} y2={y(0)} stroke="var(--border-strong)" strokeDasharray="4 4" />
      <polyline fill="none" stroke={last >= 0 ? 'var(--bullish)' : 'var(--bearish)'} strokeWidth="2" points={all.map((p, i) => `${x(i)},${y(p.total)}`).join(' ')} />
      {points.map((p, i) => (
        <circle key={i} cx={x(i + 1)} cy={y(p.total)} r="4" fill={p.pnl >= 0 ? 'var(--bullish)' : 'var(--bearish)'} stroke="var(--bg-surface)" strokeWidth="2">
          <title>{`${when(p.at)} ${p.symbol}\nTrade ${signed(p.pnl)}\nRunning ${signed(p.total)}\nBelow peak ${money(p.drawdown)}`}</title>
        </circle>
      ))}
    </svg>
  );
}

function Results({ items }: { items: Array<{ key: string; label: string; netPnl: number; note: string }> }) {
  return (
    <div style={{ display: 'grid', gap: 6 }} className="tabular-nums">
      {items.map((g) => (
        <div key={g.key} style={row}>
          <span>{g.label} <span style={{ color: 'var(--text-muted)' }}>{g.note}</span></span>
          <span style={{ color: tone(g.netPnl), fontWeight: 500 }}>{signed(g.netPnl)}</span>
        </div>
      ))}
    </div>
  );
}

export default function PerformancePage() {
  const [accounts, setAccounts] = useState<PaperAccountDto[]>([]);
  const [selected, setSelected] = useState('');
  const [all, setAll] = useState<PaperClosedTradeDto[]>([]);
  const [period, setPeriod] = useState<Period>('ALL');
  const [strategy, setStrategy] = useState(ALL);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function load(choice?: string) {
    setLoading(true);
    setError(null);
    try {
      const list = (await apiClient.listPaperAccounts()).data;
      setAccounts(list);
      const wanted = choice ?? window.localStorage.getItem('atp_active_paper_account') ?? undefined;
      const id = wanted === ALL ? ALL : (list.find((a) => a.id === wanted) ?? list[0])?.id;
      if (!id) return;
      setSelected(id);
      const ids = id === ALL ? list.map((a) => a.id) : [id];
      const results = await Promise.all(ids.map((accountId) => apiClient.getPaperPerformance(accountId)));
      setAll(byClose(results.flatMap((r) => r.data.trades)));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  const chosen = selected === ALL ? accounts : accounts.filter((a) => a.id === selected);
  const base = chosen.reduce((total, a) => total + a.initialBalance, 0);
  const cash = chosen.reduce((total, a) => total + a.cashBalance, 0);
  const ofBase = (n: number) => (base > 0 ? `${((n / base) * 100).toFixed(2)}% of starting cash` : undefined);

  const strategies = [...new Set(all.map((t) => t.strategy))].sort();
  const mine = all.filter((t) => strategy === ALL || t.strategy === strategy);
  const trades = inPeriod(mine, period);
  const s = stats(trades);
  const today = stats(inPeriod(mine, 'TODAY'));
  const week = stats(inPeriod(mine, '7D'));
  // The strategy table always shows every strategy, so one can be picked from it.
  const matrix = groupTrades(inPeriod(all, period), 'strategy');
  const ranked = [...trades].sort((a, b) => b.netPnl - a.netPnl);
  const recent = [...trades].reverse().slice(0, 25);

  function download(kind: 'csv' | 'xls') {
    const sep = kind === 'csv' ? ',' : '\t';
    const cell = (v: string | number) => (kind === 'csv' ? `"${String(v).replace(/"/g, '""')}"` : String(v));
    const header = ['Symbol', 'Strategy', 'Qty', 'Entry', 'Exit', 'Invested', 'Charges', 'Gross P&L', 'Net P&L', 'Opened', 'Closed', 'Exit reason'];
    const lines = [header, ...trades.map((t) => [t.symbol, t.strategy, t.quantity, t.entryPrice, t.exitPrice, t.invested, t.charges, t.grossPnl, t.netPnl, t.openedAt, t.closedAt, t.exit])];
    const blob = new Blob([lines.map((l) => l.map(cell).join(sep)).join('\n')], { type: kind === 'csv' ? 'text/csv;charset=utf-8;' : 'application/vnd.ms-excel;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `performance-${period.toLowerCase()}.${kind}`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const none = <div style={{ color: 'var(--text-muted)', fontSize: '0.8125rem' }}>No closed trades in this period.</div>;
  const extremes = (list: PaperClosedTradeDto[]) =>
    list.length === 0 ? none : <Results items={list.map((t, i) => ({ key: `${t.symbol}-${i}`, label: t.symbol, note: `${roi(t).toFixed(1)}% · ${t.exit}`, netPnl: t.netPnl }))} />;

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginBottom: 4 }}>Home &rsaquo; Performance</div>
          <h1 style={{ margin: 0, fontSize: '1.75rem', fontWeight: 500 }}>Performance</h1>
          <div style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)', marginTop: 4 }}>Closed paper trades, after charges</div>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" style={chip(false)} disabled={trades.length === 0} onClick={() => download('csv')}>Export CSV</button>
          <button type="button" style={chip(false)} disabled={trades.length === 0} onClick={() => download('xls')}>Export Excel</button>
          <button type="button" style={chip(false)} onClick={() => void load(selected)}>Refresh</button>
        </div>
      </div>

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        {PERIODS.map(([key, label]) => (
          <button key={key} type="button" aria-pressed={period === key} style={chip(period === key)} onClick={() => setPeriod(key)}>{label}</button>
        ))}
        <span style={{ width: 8 }} />
        {[ALL, ...strategies].map((name) => (
          <button key={name} type="button" aria-pressed={strategy === name} style={chip(strategy === name)} onClick={() => setStrategy(name)}>
            {name === ALL ? 'All strategies' : name}
          </button>
        ))}
        {accounts.length > 0 && (
          <select aria-label="Portfolio" value={selected} onChange={(e) => { setStrategy(ALL); void load(e.target.value); }} style={{ ...chip(false), marginLeft: 'auto', backgroundColor: 'var(--bg-elevated)' }}>
            {accounts.length > 1 && <option value={ALL}>All portfolios</option>}
            {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        )}
      </div>

      {error ? (
        <ErrorState message={error} />
      ) : loading ? (
        <LoadingState label="Loading performance" />
      ) : (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 12 }} className="tabular-nums">
            <Tile label="Cash balance" value={money(cash)} note={`Started with ${money(base)}`} />
            <Tile label="Net P&L" value={signed(s.netPnl)} color={tone(s.netPnl)} note={ofBase(s.netPnl)} />
            <Tile label="Gross P&L" value={signed(s.grossPnl)} color={tone(s.grossPnl)} note={`Charges ${money(s.charges)}`} />
            <Tile label="Today" value={signed(today.netPnl)} color={tone(today.netPnl)} note={`${today.wins}W / ${today.losses}L`} />
            <Tile label="Last 7 days" value={signed(week.netPnl)} color={tone(week.netPnl)} note={`${week.wins}W / ${week.losses}L`} />
            <Tile label="Win rate" value={`${s.winRate.toFixed(1)}%`} note={`${s.wins}W / ${s.losses}L · streak ${s.streak}`} />
            <Tile label="Profit factor" value={s.profitFactor === null ? '—' : s.profitFactor.toFixed(2)} note={s.profitFactor === null ? 'No losing trade yet' : 'Won ÷ lost'} />
            <Tile label="Expectancy per trade" value={signed(s.expectancy)} color={tone(s.expectancy)} note={`Avg win ${money(s.avgWin)} · loss ${money(s.avgLoss)}`} />
            <Tile label="Max drawdown" value={money(s.maxDrawdown)} note={ofBase(s.maxDrawdown)} />
            <Tile label="Best trade" value={signed(s.best)} color={tone(s.best)} note={`Worst ${signed(s.worst)}`} />
            <Tile label="Winners held" value={held(s.holdWinMinutes)} note={`Losers held ${held(s.holdLossMinutes)}`} />
          </div>

          {trades.length === 0 ? (
            <Card title="Closed trades">{none}</Card>
          ) : (
            <>
              <Card title="Running net P&L" subtitle={`After each of ${s.trades} closed trades; hover a point for details`}>
                <Curve points={s.curve} />
              </Card>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 16, alignItems: 'start' }}>
                <Card title="By week" subtitle="Week starting Monday, last 8">
                  <Results items={byWeek(trades).slice(-8).map((w) => ({ key: w.week, label: day(w.week), note: tradeCount(w.trades), netPnl: w.netPnl }))} />
                </Card>
                <Card title="By entry time (IST)" subtitle="When the position was opened">
                  <Results items={byEntryHour(trades).map((h) => ({ key: h.label, label: h.label, note: `${h.wins}W / ${h.trades - h.wins}L`, netPnl: h.netPnl }))} />
                </Card>
                <Card title="By exit reason" subtitle="What closed the position">
                  <Results items={groupTrades(trades, 'exit').map((e) => ({ key: e.key, label: e.key, note: tradeCount(e.trades), netPnl: e.netPnl }))} />
                </Card>
              </div>
            </>
          )}

          {matrix.length > 0 && (
            <Card title="By strategy" subtitle="Pick a strategy to filter the page">
              <div style={{ overflowX: 'auto' }}>
                <table style={table} className="tabular-nums">
                  <thead>
                    <tr style={headRow}>
                      <th style={th(false)}>Strategy</th><th style={th()}>Trades</th><th style={th()}>W / L</th><th style={th()}>Win %</th>
                      <th style={th()}>Profit factor</th><th style={th()}>Per trade</th><th style={th()}>Charges</th><th style={th()}>Net P&L</th>
                    </tr>
                  </thead>
                  <tbody>
                    {matrix.map((g) => (
                      <tr key={g.key} style={{ ...bodyRow, backgroundColor: strategy === g.key ? 'var(--bg-elevated)' : 'transparent' }}>
                        <td style={td(false)}>
                          <button type="button" onClick={() => setStrategy(strategy === g.key ? ALL : g.key)} style={{ background: 'none', border: 'none', padding: 0, color: 'var(--text-primary)', fontWeight: 500, cursor: 'pointer' }}>{g.key}</button>
                        </td>
                        <td style={td()}>{g.trades}</td>
                        <td style={td()}>{g.wins} / {g.losses}</td>
                        <td style={td()}>{g.winRate.toFixed(1)}%</td>
                        <td style={td()}>{g.profitFactor === null ? '—' : g.profitFactor.toFixed(2)}</td>
                        <td style={{ ...td(), color: tone(g.expectancy) }}>{signed(g.expectancy)}</td>
                        <td style={td()}>{money(g.charges)}</td>
                        <td style={{ ...td(), color: tone(g.netPnl), fontWeight: 500 }}>{signed(g.netPnl)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}

          {trades.length > 0 && (
            <>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 16, alignItems: 'start' }}>
                <Card title="Top winners">{extremes(ranked.filter((t) => t.netPnl > 0).slice(0, 5))}</Card>
                <Card title="Biggest losers">{extremes(ranked.filter((t) => t.netPnl < 0).slice(-5).reverse())}</Card>
              </div>
              <Card title="Recent trades" subtitle={`Latest ${recent.length} of ${trades.length}; exports hold all of them`}>
                <div style={{ overflowX: 'auto' }}>
                  <table style={table} className="tabular-nums">
                    <thead>
                      <tr style={headRow}>
                        <th style={th(false)}>Symbol</th><th style={th(false)}>Closed</th><th style={th()}>Qty</th><th style={th()}>Entry → exit</th>
                        <th style={th()}>Invested</th><th style={th()}>Charges</th><th style={th()}>Net P&L</th><th style={th()}>Return</th><th style={th()}>Held</th><th style={th(false)}>Exit reason</th>
                      </tr>
                    </thead>
                    <tbody>
                      {recent.map((t, i) => (
                        <tr key={`${t.symbol}-${t.closedAt}-${i}`} style={bodyRow}>
                          <td style={{ ...td(false), fontWeight: 500 }}>{t.symbol}</td>
                          <td style={{ ...td(false), color: 'var(--text-secondary)' }}>{when(t.closedAt)}</td>
                          <td style={td()}>{t.quantity}</td>
                          <td style={td()}>{money(t.entryPrice)} → {money(t.exitPrice)}</td>
                          <td style={td()}>{money(t.invested)}</td>
                          <td style={td()}>{money(t.charges)}</td>
                          <td style={{ ...td(), color: tone(t.netPnl), fontWeight: 500 }}>{signed(t.netPnl)}</td>
                          <td style={td()}>{roi(t).toFixed(2)}%</td>
                          <td style={td()}>{held(Math.round((Date.parse(t.closedAt) - Date.parse(t.openedAt)) / 60_000))}</td>
                          <td style={{ ...td(false), color: 'var(--text-secondary)' }}>{t.exit}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>
            </>
          )}
        </>
      )}
    </div>
  );
}
