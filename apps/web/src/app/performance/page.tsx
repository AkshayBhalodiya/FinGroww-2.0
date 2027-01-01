'use client';

import { useEffect, useState } from 'react';
import type { PaperAccountDto, PaperClosedTradeDto } from '@atp/types';
import { Card, ErrorState, LoadingState } from '../../components/ui/Primitives';
import { apiClient } from '../../lib/api';
import { downloadTable } from '../../lib/download';
import { Period, SERVICES, Service, byClose, byEntryHour, byWeek, groupTrades, inPeriod, serviceCapital, serviceOf, stats } from '../../lib/performance';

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

/** One colour per service, in a fixed order, so filtering never repaints a line. */
const SERVICE_COLORS: Record<Service, string> = {
  'AI - Radar': '#338ced', 'AI - ZTH': '#e76624', 'AI - Wealth': '#00a888', ComeBack: '#d28e05', 'Pasted tip': '#e24d8b', Manual: '#0aac23',
};

/** Each service's running net result on one scale; a line is flat while other services close trades. */
function ServiceCurves({ trades }: { trades: PaperClosedTradeDto[] }) {
  const [at, setAt] = useState<number | null>(null);
  const ordered = byClose(trades);
  const lines = SERVICES.filter((name) => ordered.some((t) => serviceOf(t) === name)).map((name) => {
    let total = 0;
    return { name, totals: [0, ...ordered.map((t) => (total += serviceOf(t) === name ? t.netPnl : 0))] };
  });
  const values = lines.flatMap((l) => l.totals);
  const min = Math.min(0, ...values);
  const span = Math.max(1, Math.max(0, ...values) - min);
  const x = (i: number) => (i / Math.max(1, ordered.length)) * 600;
  const y = (v: number) => 150 - ((v - min) / span) * 140;
  const point = at ?? ordered.length;
  const trade = point > 0 ? ordered[point - 1] : undefined;
  return (
    <div style={{ display: 'grid', gap: 8 }}>
      <svg
        viewBox="-6 0 612 160"
        style={{ width: '100%', maxHeight: 220 }}
        role="img"
        aria-label="Running net result of each service; the By service table holds the same totals"
        onMouseMove={(e) => {
          const box = e.currentTarget.getScreenCTM();
          if (!box) return;
          const svgX = (e.clientX - box.e) / box.a;
          setAt(Math.max(0, Math.min(ordered.length, Math.round((svgX / 600) * ordered.length))));
        }}
        onMouseLeave={() => setAt(null)}
      >
        <rect x="-6" y="0" width="612" height="160" fill="transparent" />
        <line x1="0" x2="600" y1={y(0)} y2={y(0)} stroke="var(--border-strong)" strokeDasharray="4 4" />
        {at !== null && <line x1={x(at)} x2={x(at)} y1="0" y2="160" stroke="var(--border-strong)" />}
        {lines.map((l) => (
          <g key={l.name}>
            <polyline fill="none" stroke={SERVICE_COLORS[l.name]} strokeWidth="2" strokeLinejoin="round" points={l.totals.map((v, i) => `${x(i)},${y(v)}`).join(' ')} />
            <circle cx={x(point)} cy={y(l.totals[point])} r="4" fill={SERVICE_COLORS[l.name]} stroke="var(--bg-surface)" strokeWidth="2" />
          </g>
        ))}
      </svg>
      <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
        {at === null ? 'Latest totals' : trade ? `After ${when(trade.closedAt)} ${trade.symbol}` : 'Before the first trade'}
      </div>
      <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', fontSize: '0.8125rem' }} className="tabular-nums">
        {lines.map((l) => (
          <span key={l.name} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <span aria-hidden style={{ width: 12, height: 3, borderRadius: 2, backgroundColor: SERVICE_COLORS[l.name] }} />
            <span style={{ color: 'var(--text-secondary)' }}>{l.name}</span>
            <span>{signed(l.totals[point])}</span>
          </span>
        ))}
      </div>
    </div>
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

async function openResult(accountIds: string[]) {
  const held = (await Promise.all(accountIds.map((id) => apiClient.listPaperPositions(id)))).flatMap((r) => r.data).filter((p) => p.quantity > 0);
  const amounts = await Promise.all(
    held.map(async (p) => ((p.lastPrice ?? (await apiClient.getPaperQuote(p.symbol)).data.price) - p.averagePrice) * p.quantity),
  );
  const invested = held.reduce((total, p) => total + p.averagePrice * p.quantity, 0);
  return { amount: amounts.reduce((total, a) => total + a, 0), positions: held.length, invested };
}

export default function PerformancePage() {
  const [accounts, setAccounts] = useState<PaperAccountDto[]>([]);
  const [selected, setSelected] = useState('');
  const [all, setAll] = useState<PaperClosedTradeDto[]>([]);
  /** Result of what is still held, at current prices; null until every price is in. */
  const [openPnl, setOpenPnl] = useState<{ amount: number; positions: number; invested: number } | null>(null);
  const [period, setPeriod] = useState<Period>('ALL');
  const [strategy, setStrategy] = useState(ALL);
  const [service, setService] = useState<Service | null>(null);
  const [overlay, setOverlay] = useState(false);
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
      setOpenPnl(null);
      void openResult(ids).then(setOpenPnl).catch(() => {});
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

  const ofService = all.filter((t) => service === null || serviceOf(t) === service);
  const strategies = [...new Set(ofService.map((t) => t.strategy))].sort();
  const mine = ofService.filter((t) => strategy === ALL || t.strategy === strategy);
  // Every service is listed, so one with no trades yet shows as such.
  const services = SERVICES.map((name) => {
    const list = all.filter((t) => serviceOf(t) === name);
    const shown = stats(inPeriod(list, period));
    const capital = serviceCapital(name, chosen);
    const rated = inPeriod(list, period).filter((t) => t.rMultiple !== undefined);
    return {
      name,
      capital,
      today: stats(inPeriod(list, 'TODAY')).netPnl,
      week: stats(inPeriod(list, '7D')).netPnl,
      shown,
      roi: capital.amount > 0 ? (shown.netPnl / capital.amount) * 100 : 0,
      averageR: rated.length ? rated.reduce((total, t) => total + t.rMultiple!, 0) / rated.length : null,
    };
  });
  const trades = inPeriod(mine, period);
  const s = stats(trades);
  const today = stats(inPeriod(mine, 'TODAY'));
  const week = stats(inPeriod(mine, '7D'));
  // The strategy table always shows every strategy, so one can be picked from it.
  const matrix = groupTrades(inPeriod(ofService, period), 'strategy');
  const withR = trades.filter((t) => t.rMultiple !== undefined);
  const averageR = withR.length ? withR.reduce((total, t) => total + t.rMultiple!, 0) / withR.length : null;
  const ranked = [...trades].sort((a, b) => b.netPnl - a.netPnl);
  const recent = [...trades].reverse().slice(0, 25);

  function download(kind: 'csv' | 'xls') {
    const header = ['Symbol', 'Strategy', 'Qty', 'Entry', 'Exit', 'Invested', 'Charges', 'Gross P&L', 'Net P&L', 'R', 'Opened', 'Closed', 'Exit reason'];
    downloadTable(`performance-${period.toLowerCase()}`, kind, [header, ...trades.map((t) => [t.symbol, t.strategy, t.quantity, t.entryPrice, t.exitPrice, t.invested, t.charges, t.grossPnl, t.netPnl, t.rMultiple ?? '', t.openedAt, t.closedAt, t.exit])]);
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
        <span style={{ width: 8 }} />
        {[null, ...SERVICES].map((name) => (
          <button key={name ?? ALL} type="button" aria-pressed={service === name} style={chip(service === name)} onClick={() => { setStrategy(ALL); setService(name); }}>
            {name ?? 'All services'}
          </button>
        ))}
        {accounts.length > 0 && (
          <select aria-label="Portfolio" value={selected} onChange={(e) => { setStrategy(ALL); setService(null); void load(e.target.value); }} style={{ ...chip(false), marginLeft: 'auto', backgroundColor: 'var(--bg-elevated)' }}>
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
            <Tile
              label="Capital in use"
              value={openPnl && cash + openPnl.invested > 0 ? `${((openPnl.invested / (cash + openPnl.invested)) * 100).toFixed(1)}%` : '—'}
              note={openPnl ? `${money(openPnl.invested)} in open positions, at cost` : 'Reading positions'}
            />
            <Tile label="Net P&L" value={signed(s.netPnl)} color={tone(s.netPnl)} note={ofBase(s.netPnl)} />
            <Tile label="Gross P&L" value={signed(s.grossPnl)} color={tone(s.grossPnl)} note={`Charges ${money(s.charges)}`} />
            <Tile label="Today" value={signed(today.netPnl)} color={tone(today.netPnl)} note={`${today.wins}W / ${today.losses}L`} />
            <Tile label="Last 7 days" value={signed(week.netPnl)} color={tone(week.netPnl)} note={`${week.wins}W / ${week.losses}L`} />
            <Tile label="Win rate" value={`${s.winRate.toFixed(1)}%`} note={`${s.wins}W / ${s.losses}L · streak ${s.streak}`} />
            <Tile label="Profit factor" value={s.profitFactor === null ? '—' : s.profitFactor.toFixed(2)} note={s.profitFactor === null ? 'No losing trade yet' : `Won ÷ lost${s.avgWin > 0 && s.avgLoss !== 0 ? ` · average win is ${(s.avgWin / Math.abs(s.avgLoss)).toFixed(2)}× the average loss` : ''}`} />
            <Tile label="Expectancy per trade" value={signed(s.expectancy)} color={tone(s.expectancy)} note={`Avg win ${money(s.avgWin)} · loss ${money(s.avgLoss)}`} />
            <Tile label="Max drawdown" value={money(s.maxDrawdown)} note={[ofBase(s.maxDrawdown), s.maxDrawdown !== 0 ? `net is ${(s.netPnl / Math.abs(s.maxDrawdown)).toFixed(2)}× this` : undefined].filter(Boolean).join(' · ') || undefined} />
            <Tile label="Best trade" value={signed(s.best)} color={tone(s.best)} note={`Worst ${signed(s.worst)}`} />
            <Tile label="Open P&L" value={openPnl ? signed(openPnl.amount) : '—'} color={openPnl ? tone(openPnl.amount) : undefined} note={openPnl ? `${openPnl.positions} held now, before exit charges` : 'Reading prices'} />
            <Tile label="Average R" value={averageR === null ? '—' : `${averageR.toFixed(2)}R`} color={averageR === null ? undefined : tone(averageR)} note={`${withR.length} of ${tradeCount(trades.length)} had a stop at entry`} />
            <Tile label="Winners held" value={held(s.holdWinMinutes)} note={`Losers held ${held(s.holdLossMinutes)}`} />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 12 }} className="tabular-nums">
            {services.filter((g) => g.name !== 'Manual' && g.name !== 'Pasted tip').map((g) => (
              <div key={g.name} style={{ padding: 16, borderRadius: 12, backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', borderTop: `3px solid ${SERVICE_COLORS[g.name]}`, display: 'grid', gap: 8 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <span style={{ fontWeight: 500 }}>{g.name}</span>
                  <button type="button" aria-pressed={service === g.name} aria-label={`Filter by ${g.name}`} style={chip(service === g.name)} onClick={() => { setStrategy(ALL); setService(service === g.name ? null : g.name); }}>Filter</button>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                  <div>
                    <div style={{ fontSize: '1.25rem', fontWeight: 500, color: tone(g.shown.netPnl) }}>{signed(g.shown.netPnl)}</div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{g.roi.toFixed(2)}% on {money(g.capital.amount)}{g.capital.capped ? ' cap' : ''}</div>
                  </div>
                  <div style={{ fontSize: '0.75rem', textAlign: 'right', color: 'var(--text-secondary)' }}>
                    <div>Today <span style={{ color: tone(g.today) }}>{signed(g.today)}</span></div>
                    <div>7 days <span style={{ color: tone(g.week) }}>{signed(g.week)}</span></div>
                  </div>
                </div>
                <div aria-hidden style={{ display: 'flex', gap: 2, height: 4, borderRadius: 2, overflow: 'hidden', backgroundColor: 'var(--border-subtle)' }}>
                  {g.shown.wins > 0 && <span style={{ flex: g.shown.wins, backgroundColor: 'var(--bullish)' }} />}
                  {g.shown.losses > 0 && <span style={{ flex: g.shown.losses, backgroundColor: 'var(--bearish)' }} />}
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                  <span>{g.shown.wins}W / {g.shown.losses}L{g.shown.trades ? ` (${g.shown.winRate.toFixed(0)}%)` : ''}</span>
                  <span>PF {g.shown.profitFactor === null ? '—' : g.shown.profitFactor.toFixed(2)} · {g.averageR === null ? '—' : `${g.averageR.toFixed(2)}R`}</span>
                </div>
              </div>
            ))}
          </div>

          <Card title="By service" subtitle="Return is on the desk's capital cap where one is set, else on starting cash. Pick a service to filter the page.">
            <div style={{ overflowX: 'auto' }}>
              <table style={table} className="tabular-nums">
                <thead>
                  <tr style={headRow}>
                    <th style={th(false)}>Service</th><th style={th()}>Capital</th><th style={th()}>Today</th><th style={th()}>7 days</th>
                    <th style={th()}>Net P&L</th><th style={th()}>Return</th><th style={th()}>W / L</th><th style={th()}>Win %</th><th style={th()}>Profit factor</th><th style={th()}>Average R</th>
                  </tr>
                </thead>
                <tbody>
                  {services.map((g) => (
                    <tr key={g.name} style={{ ...bodyRow, backgroundColor: service === g.name ? 'var(--bg-elevated)' : 'transparent' }}>
                      <td style={td(false)}>
                        <button type="button" aria-pressed={service === g.name} onClick={() => { setStrategy(ALL); setService(service === g.name ? null : g.name); }} style={{ background: 'none', border: 'none', padding: 0, color: 'var(--text-primary)', fontWeight: 500, cursor: 'pointer' }}>{g.name}</button>
                      </td>
                      <td style={td()}>{money(g.capital.amount)}{g.capital.capped && <span style={{ color: 'var(--text-muted)' }}> cap</span>}</td>
                      <td style={{ ...td(), color: tone(g.today) }}>{signed(g.today)}</td>
                      <td style={{ ...td(), color: tone(g.week) }}>{signed(g.week)}</td>
                      <td style={{ ...td(), color: tone(g.shown.netPnl), fontWeight: 500 }}>{signed(g.shown.netPnl)}</td>
                      <td style={{ ...td(), color: tone(g.shown.netPnl) }}>{g.roi.toFixed(2)}%</td>
                      <td style={td()}>{g.shown.wins} / {g.shown.losses}</td>
                      <td style={td()}>{g.shown.trades ? `${g.shown.winRate.toFixed(1)}%` : '—'}</td>
                      <td style={td()}>{g.shown.profitFactor === null ? '—' : g.shown.profitFactor.toFixed(2)}</td>
                      <td style={td()}>{g.averageR === null ? '—' : `${g.averageR.toFixed(2)}R`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          {trades.length === 0 ? (
            <Card title="Closed trades">{none}</Card>
          ) : (
            <>
              <Card title="Running net P&L" subtitle={`After each of ${s.trades} closed trades; hover a point for details`}>
                <div style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
                  <button type="button" aria-pressed={!overlay} style={chip(!overlay)} onClick={() => setOverlay(false)}>All together</button>
                  <button type="button" aria-pressed={overlay} style={chip(overlay)} onClick={() => setOverlay(true)}>By service</button>
                </div>
                {overlay ? <ServiceCurves trades={trades} /> : <Curve points={s.curve} />}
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
                        <th style={th()}>Invested</th><th style={th()}>Charges</th><th style={th()}>Net P&L</th><th style={th()}>Return</th><th style={th()}>R</th><th style={th()}>Held</th><th style={th(false)}>Exit reason</th>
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
                          <td style={td()}>{t.rMultiple === undefined ? '—' : t.rMultiple.toFixed(2)}</td>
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
