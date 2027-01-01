'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { PaperAccountDto, PaperInstrument, PaperLimitUseDto, PaperWaitingDto, PriceWaitMode, SetupItem, paperSymbolLabel } from '@atp/types';
import { Card, ErrorState, LoadingState } from '../../components/ui/Primitives';
import { useLiveMarket } from '../../components/AppShell';
import { apiClient } from '../../lib/api';
import { Approvals } from '../../components/Approvals';
import { Book, loadBook } from '../../lib/book';
import { dayPnl } from '../../lib/day-pnl';
import { inPeriod, stats } from '../../lib/performance';

type Tab = 'DESK' | 'MONITOR' | 'COMPARISON' | 'SETTINGS';
type Monitor = Awaited<ReturnType<typeof apiClient.getRadarMonitor>>['data'];
type Risk = Awaited<ReturnType<typeof apiClient.getRiskSettings>>['data'];

const TABS: Array<[Tab, string]> = [['DESK', 'AI Desk'], ['MONITOR', 'Radar Monitor'], ['COMPARISON', 'AI vs tips vs manual'], ['SETTINGS', 'Settings']];
const INSTRUMENTS: Array<[PaperInstrument, string]> = [['STOCKS', 'Shares'], ['INDEX_OPTIONS', 'Index options'], ['INDEX_FUTURES', 'Index futures']];
const SCORES = [65, 72, 80];

const fmt2 = (n: number) => n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const money = (n: number) => `${n < 0 ? '-' : ''}₹${fmt2(Math.abs(n))}`;
const signed = (n: number) => `${n > 0 ? '+' : ''}${money(n)}`;
const price = (n: number | undefined) => (n === undefined ? '—' : money(n));
const tone = (n: number) => (n > 0 ? 'var(--bullish)' : n < 0 ? 'var(--bearish)' : 'var(--text-primary)');
const byTheScanner = (source?: string) => source !== undefined && !['Manual', 'Pasted tip', 'AI - ZTH', 'AI - Wealth'].includes(source) && !source.startsWith('ComeBack');

const button = { height: 32, padding: '0 12px', borderRadius: 8, border: '1px solid var(--border-subtle)', backgroundColor: 'var(--bg-elevated)', color: 'var(--text-primary)', fontSize: '0.8125rem' } as const;
const chip = (on: boolean) => ({ ...button, borderColor: on ? 'var(--border-strong)' : 'var(--border-subtle)', backgroundColor: on ? 'var(--bg-elevated)' : 'transparent', color: on ? 'var(--text-primary)' : 'var(--text-secondary)' }) as const;
const table = { width: '100%', borderCollapse: 'collapse', fontSize: '0.8125rem', whiteSpace: 'nowrap' } as const;
const line = { borderBottom: '1px solid var(--border-subtle)' } as const;
const cell = (right = true) => ({ padding: 8, textAlign: right ? 'right' : 'left' }) as const;
const muted = { color: 'var(--text-muted)', fontSize: '0.8125rem' } as const;
const row = { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' } as const;
const grid = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12 } as const;

function Tile({ label, value, note, color }: { label: string; value: string; note?: string; color?: string }) {
  return (
    <div style={{ padding: 16, borderRadius: 12, backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}>
      <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>{label}</div>
      <div style={{ fontSize: '1.375rem', fontWeight: 500, color }}>{value}</div>
      {note && <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{note}</div>}
    </div>
  );
}

function Table({ columns, empty, children }: { columns: Array<[string, boolean?]>; empty: string | null; children: React.ReactNode }) {
  if (empty) return <div style={muted}>{empty}</div>;
  return (
    <div style={{ overflowX: 'auto' }}>
      <table style={table} className="tabular-nums">
        <thead>
          <tr style={{ ...line, color: 'var(--text-secondary)' }}>
            {columns.map(([label, left]) => <th key={label} style={cell(!left)}>{label}</th>)}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

function Meter({ label, used, limit, text }: { label: string; used: number; limit: number; text: string }) {
  const share = limit > 0 ? Math.min(100, (used / limit) * 100) : 0;
  return (
    <div style={{ display: 'grid', gap: 4 }}>
      <div style={{ ...row, justifyContent: 'space-between', fontSize: '0.8125rem' }}>
        <span style={{ color: 'var(--text-secondary)' }}>{label}</span>
        <span>{text}</span>
      </div>
      {limit > 0 && (
        <div role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={limit} aria-valuenow={Math.min(used, limit)} style={{ height: 6, borderRadius: 3, backgroundColor: 'var(--bg-elevated)' }}>
          <div style={{ width: `${share}%`, height: '100%', borderRadius: 3, backgroundColor: share >= 100 ? 'var(--bearish)' : 'var(--text-secondary)' }} />
        </div>
      )}
    </div>
  );
}

/** How much of today's limits this portfolio has used. */
function LimitsToday({ account, risk, use, pnl }: { account: PaperAccountDto; risk: Risk; use: PaperLimitUseDto; pnl: number }) {
  const mode = risk.autoPaused ? 'Stopped' : !account.autoTrade ? 'Server auto-trade off' : account.approvalRequired ? 'Asks you first' : 'Automatic';
  const maxTrades = risk.maxAutoTradesPerDay ?? 0;
  return (
    <Card title="Risk limits today" subtitle={`${account.name} · ${mode} · AI today ${signed(pnl)}`}>
      <div style={{ display: 'grid', gap: 10 }} className="tabular-nums">
        <Meter label="Auto trades today" used={use.autoTrades} limit={maxTrades} text={maxTrades ? `${use.autoTrades} of ${maxTrades}` : `${use.autoTrades}, no limit set`} />
        <Meter label="Open positions (all)" used={use.openPositions} limit={risk.maxOpenPositions} text={`${use.openPositions} of ${risk.maxOpenPositions}`} />
        <Meter label="Loss booked today" used={use.realisedLoss} limit={risk.dailyLossLimit} text={`${money(use.realisedLoss)} of ${money(risk.dailyLossLimit)}`} />
      </div>
    </Card>
  );
}

/** Setups that passed every check but the price. Hidden when waiting is off. */
function Waiting({ accountId, busy, run }: { accountId: string; busy: boolean; run: (action: () => Promise<string>) => Promise<void> }) {
  const [rows, setRows] = useState<PaperWaitingDto[]>([]);

  useEffect(() => {
    const load = () => void apiClient.listPaperWaiting(accountId).then((res) => setRows(res.data)).catch(() => {});
    load();
    const timer = setInterval(load, 15_000);
    return () => clearInterval(timer);
  }, [accountId, busy]);

  return (
    <Card title={`Waiting for price (${rows.length})`} subtitle="Bought by the server when the price arrives, even with this page closed. Good for today only.">
      <Table columns={[['Symbol', true], ['Buys at'], ['Stop-loss'], ['Target'], ['']]} empty={rows.length ? null : 'Nothing is waiting for its price.'}>
        {rows.map((w) => (
          <tr key={w.id} style={line}>
            <td style={{ ...cell(false), fontWeight: 500 }}>{paperSymbolLabel(w.symbol)}</td>
            <td style={cell()}>{w.low === w.high ? money(w.entry) : `${money(w.low)} to ${money(w.high)}`}</td>
            <td style={cell()}>{money(w.stopLoss)}</td>
            <td style={cell()}>{money(w.target)}</td>
            <td style={cell()}>
              <button type="button" style={button} disabled={busy} onClick={() => void run(async () => {
                await apiClient.cancelPaperWaiting(w.id);
                return `Stopped waiting for ${paperSymbolLabel(w.symbol)}.`;
              })}>Remove</button>
            </td>
          </tr>
        ))}
      </Table>
    </Card>
  );
}

export default function AiRadarPage() {
  const { overview } = useLiveMarket();
  const [tab, setTab] = useState<Tab>('DESK');
  const [book, setBook] = useState<Book | null>(null);
  const [setups, setSetups] = useState<SetupItem[]>([]);
  const [monitor, setMonitor] = useState<Monitor | null>(null);
  const [risk, setRisk] = useState<Risk | null>(null);
  const [minScore, setMinScore] = useState(72);
  const [maxOpen, setMaxOpen] = useState('');
  const [lossLimit, setLossLimit] = useState('');
  const [autoCapital, setAutoCapital] = useState('');
  const [maxTrades, setMaxTrades] = useState('');
  const [limits, setToday] = useState<{ use: PaperLimitUseDto; waiting: number; approvals: number } | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [selectedSetup, setSelectedSetup] = useState<SetupItem | null>(null);
  const [checkSymbol, setCheckSymbol] = useState('');

  const load = useCallback(async () => {
    try {
      const [sRes, mRes, accRes] = await Promise.all([apiClient.listSetups(), apiClient.getRadarMonitor(), apiClient.listPaperAccounts()]);
      setSetups(sRes.data);
      setMonitor(mRes.data);
      const saved = window.localStorage.getItem('atp_active_paper_account');
      const account = accRes.data.find((a) => a.id === saved) ?? accRes.data[0];
      setBook(account ? await loadBook(account) : null);
      if (account) {
        const [use, waiting, approvals] = await Promise.all([
          apiClient.getPaperLimitUse(account.id),
          apiClient.listPaperWaiting(account.id),
          apiClient.listPaperProposals(account.id),
        ]);
        setToday({ use: use.data, waiting: waiting.data.length, approvals: approvals.data.length });
      } else setToday(null);
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), 15_000);
    return () => clearInterval(timer);
  }, [load]);

  // Loaded once, so the 15-second refresh does not overwrite what is being typed.
  useEffect(() => {
    apiClient.getRiskSettings().then((r) => {
      setRisk(r.data);
      setMaxOpen(String(r.data.maxOpenPositions));
      setLossLimit(String(r.data.dailyLossLimit));
      setAutoCapital(r.data.autoCapital ? String(r.data.autoCapital) : '');
      setMaxTrades(r.data.maxAutoTradesPerDay ? String(r.data.maxAutoTradesPerDay) : '');
    }).catch(() => undefined);
  }, []);

  async function run(action: () => Promise<string>) {
    setBusy(true);
    setMessage(null);
    try {
      setMessage(await action());
      await load();
    } catch (err) {
      setMessage(`Error: ${(err as Error).message}`);
    } finally {
      setBusy(false);
    }
  }

  const scan = () => void run(async () => {
    const res = await apiClient.scanLiveSetups();
    return `Scanned ${res.data.scanned} stocks.`;
  });

  const saveLimits = () => void run(async () => {
    const res = await apiClient.updateRiskSettings({ maxOpenPositions: Number(maxOpen), dailyLossLimit: Number(lossLimit), autoCapital: Number(autoCapital) || 0, maxAutoTradesPerDay: Number(maxTrades) || 0 });
    setRisk(res.data);
    return 'Limits saved.';
  });

  function toggleInstrument(current: PaperInstrument[], value: PaperInstrument) {
    if (!book) return;
    const next = current.includes(value) ? current.filter((i) => i !== value) : [...current, value];
    if (next.length === 0) return setMessage('Keep at least one instrument type on.');
    void run(async () => {
      await apiClient.setPaperInstruments(book.account.id, next);
      return 'Saved what auto-trade may buy.';
    });
  }

  if (loading) return <LoadingState label="Loading AI Radar" />;

  const orders = book?.orders ?? [];
  const sourceOf = (symbol: string) => orders.find((o) => o.symbol === symbol && o.side === 'BUY' && o.status === 'FILLED')?.source;
  const open = (book?.rows ?? []).filter((r) => byTheScanner(sourceOf(r.symbol)));
  const closed = book?.closed ?? [];
  const aiClosed = closed.filter((t) => t.origin === 'Auto-trade');
  const aiToday = inPeriod(aiClosed, 'TODAY');
  const invested = open.reduce((total, r) => total + r.invested, 0);
  const openPnl = open.reduce((total, r) => total + r.pnl, 0);
  const aiSymbols = new Set([...open.map((r) => r.symbol), ...aiClosed.map((t) => t.symbol)]);
  const today = dayPnl(
    orders.filter((o) => aiSymbols.has(o.symbol)),
    (symbol) => open.find((r) => r.symbol === symbol)?.price,
    (symbol) => {
      const quote = overview?.stocks?.find((s) => s.symbol.toUpperCase() === symbol);
      return quote ? quote.lastPrice / (1 + quote.changePercent / 100) : undefined;
    },
  );
  const totalPnl = stats(aiClosed).netPnl + openPnl;
  const bookedToday = stats(inPeriod(closed, 'TODAY')).netPnl;
  const qualified = setups.filter((s) => s.score >= minScore);
  const instruments = book?.account.autoInstruments ?? (['STOCKS'] as PaperInstrument[]);
  const groups = [
    { label: 'AI (auto-trade)', list: aiClosed },
    { label: 'Pasted tips', list: closed.filter((t) => t.strategy === 'Pasted tip') },
    { label: 'Manual', list: closed.filter((t) => t.origin !== 'Auto-trade' && t.strategy !== 'Pasted tip' && t.strategy !== 'AI - ZTH' && t.strategy !== 'AI - Wealth' && !t.strategy?.startsWith('ComeBack')) },
    { label: 'AI - ZTH (your clicks)', list: closed.filter((t) => t.strategy === 'AI - ZTH') },
    { label: 'AI - Wealth (your clicks)', list: closed.filter((t) => t.strategy === 'AI - Wealth') },
    { label: 'ComeBack (your clicks)', list: closed.filter((t) => t.strategy?.startsWith('ComeBack')) },
  ].map((g) => ({ label: g.label, ...stats(g.list) }));

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div style={{ ...row, justifyContent: 'space-between', gap: 12 }}>
        <div>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginBottom: 4 }}>Home &rsaquo; AI Radar</div>
          <h1 style={{ margin: 0, fontSize: '1.75rem', fontWeight: 500 }}>AI Radar</h1>
        </div>
        <button type="button" style={button} disabled={busy} onClick={scan}>{busy ? 'Working...' : 'Run Radar Scan'}</button>
      </div>

      {risk && (
        <div style={{ ...row, justifyContent: 'space-between', fontSize: '0.8125rem' }}>
          <span style={{ color: risk.autoPaused ? 'var(--bearish)' : 'var(--text-secondary)' }}>
            {risk.autoPaused ? 'Auto-trade is stopped for all portfolios. Stop-losses and targets still work.' : 'Auto-trade may open new trades where you have switched it on.'}
          </span>
          <button
            type="button"
            style={{ ...button, color: risk.autoPaused ? 'var(--text-primary)' : 'var(--bearish)' }}
            disabled={busy}
            onClick={() => void run(async () => {
              const res = await apiClient.updateRiskSettings({ autoPaused: !risk.autoPaused });
              setRisk(res.data);
              return res.data.autoPaused ? 'Stopped all new auto-trade buys.' : 'Auto-trade may buy again.';
            })}
          >
            {risk.autoPaused ? 'Resume auto-trade' : 'Stop all auto buying'}
          </button>
        </div>
      )}

      {message && <div role="status" style={{ padding: '10px 12px', borderRadius: 8, border: '1px solid var(--border-strong)', fontSize: '0.8125rem' }}>{message}</div>}
      {error && <ErrorState message={error} />}

      {book && (
        <div style={grid} className="tabular-nums">
          <Tile label="Available balance" value={money(book.account.cashBalance)} note={book.account.name} />
          <Tile label="Invested by AI" value={money(invested)} note={`${open.length} open AI trades`} />
          <Tile label="AI total P&L" value={signed(totalPnl)} color={tone(totalPnl)} note="Closed after charges, plus open" />
          <Tile label="AI today's P&L" value={signed(today.amount)} color={tone(today.amount)} note={today.approximate ? 'Includes earlier days for some' : 'Booked and open'} />
        </div>
      )}

      <div style={row}>
        {TABS.map(([key, label]) => (
          <button key={key} type="button" aria-pressed={tab === key} style={chip(tab === key)} onClick={() => setTab(key)}>{label}</button>
        ))}
      </div>

      {tab === 'DESK' && (
        <>
          {book && limits && (
            <div style={grid} className="tabular-nums">
              <Tile label="Waiting for price" value={String(limits.waiting)} note="Buys when the price arrives" />
              <Tile label="Waiting for you" value={String(limits.approvals)} note="Buys that need your approval" />
              <Tile label="Open AI trades" value={money(open.reduce((total, r) => total + r.invested + r.pnl, 0))} note={`${open.length} open, at the latest prices`} />
              <Tile label="Closed today" value={signed(stats(aiToday).netPnl)} color={tone(stats(aiToday).netPnl)} note={`${aiToday.length} closed, after charges`} />
            </div>
          )}
          {book && limits && risk && <LimitsToday account={book.account} risk={risk} use={limits.use} pnl={today.amount} />}
          {book && <Approvals accountId={book.account.id} busy={busy} run={run} />}
          {book && (book.account.priceWait ?? 'OFF') !== 'OFF' && <Waiting accountId={book.account.id} busy={busy} run={run} />}
          <Card title={`Open AI trades (${open.length})`} subtitle={`Open P&L ${signed(openPnl)} at the latest prices`}>
            <Table columns={[['Symbol', true], ['Qty'], ['Buy price'], ['Price now'], ['Stop-loss'], ['Target'], ['Open P&L']]} empty={open.length ? null : 'No AI trade is open.'}>
              {open.map((r) => (
                <tr key={r.symbol} style={line}>
                  <td style={cell(false)}><div style={{ fontWeight: 500 }}>{r.symbol}</div><div style={muted}>{sourceOf(r.symbol)}</div></td>
                  <td style={cell()}>{r.quantity}</td>
                  <td style={cell()}>{money(r.average)}</td>
                  <td style={cell()}>{price(r.price)}</td>
                  <td style={cell()}>{price(r.stop)}</td>
                  <td style={cell()}>{price(r.target)}</td>
                  <td style={{ ...cell(), color: tone(r.pnl), fontWeight: 500 }}>{r.price === undefined ? '—' : signed(r.pnl)}</td>
                </tr>
              ))}
            </Table>
          </Card>

          <Card title={`AI trades closed today (${aiToday.length})`} subtitle={`${signed(stats(aiToday).netPnl)} after charges`}>
            <Table columns={[['Symbol', true], ['Qty'], ['Entry'], ['Exit'], ['Reason', true], ['Net P&L']]} empty={aiToday.length ? null : 'Nothing closed today.'}>
              {aiToday.map((t, i) => (
                <tr key={`${t.symbol}-${t.closedAt}-${i}`} style={line}>
                  <td style={{ ...cell(false), fontWeight: 500 }}>{t.symbol}</td>
                  <td style={cell()}>{t.quantity}</td>
                  <td style={cell()}>{money(t.entryPrice)}</td>
                  <td style={cell()}>{money(t.exitPrice)}</td>
                  <td style={cell(false)}>{t.exit}</td>
                  <td style={{ ...cell(), color: tone(t.netPnl) }}>{signed(t.netPnl)}</td>
                </tr>
              ))}
            </Table>
          </Card>

          <Card title={`What the Radar sees (${qualified.length})`} subtitle="Scanner setups at or above the score you pick. Click one for its analysis.">
            <div style={{ ...row, marginBottom: 12 }}>
              <span style={muted}>Show score at least</span>
              {SCORES.map((s) => <button key={s} type="button" aria-pressed={minScore === s} style={chip(minScore === s)} onClick={() => setMinScore(s)}>{s}</button>)}
            </div>
            {qualified.length === 0 && <div style={muted}>No setup at this score right now.</div>}
            <div style={{ display: 'grid', gap: 10 }} className="tabular-nums">
              {qualified.slice(0, 12).map((s) => (
                <button key={s.id} type="button" onClick={() => setSelectedSetup(s)} style={{ ...button, height: 'auto', padding: 12, display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, textAlign: 'left' }}>
                  <span>
                    <span style={{ fontWeight: 500 }}>{s.symbol}</span> · <span style={{ color: s.direction === 'BUY' ? 'var(--bullish)' : 'var(--bearish)' }}>{s.direction}</span> · <span style={{ color: 'var(--text-secondary)' }}>{s.strategyType}</span>
                  </span>
                  <span>Score {s.score}/100 · R:R {s.riskReward}:1</span>
                </button>
              ))}
            </div>
          </Card>
        </>
      )}

      {tab === 'MONITOR' && monitor && (
        <>
          <div style={grid} className="tabular-nums">
            <Tile label="Stocks watched" value={String(monitor.universeSize)} />
            <Tile label="Active setups" value={String(monitor.activeSetups)} />
            <Tile label="Passed" value={String(monitor.accepted)} note="Of the latest decisions" />
            <Tile label="Rejected" value={String(monitor.rejected)} note="Of the latest decisions" />
          </div>
          <Card title="Why signals were rejected" subtitle="Counted since the server last started">
            {monitor.gateBreakdown.length === 0 ? (
              <div style={muted}>Nothing rejected yet. Run a Radar Scan.</div>
            ) : (
              <div style={grid} className="tabular-nums">
                {monitor.gateBreakdown.map((g) => <Tile key={g.gate} label={g.gate} value={String(g.count)} />)}
              </div>
            )}
          </Card>
          <Card title="Check a stock" subtitle={`${monitor.recentAudit.length} recent decisions`}>
            <input aria-label="Filter by symbol" placeholder="Symbol, e.g. RELIANCE" value={checkSymbol} onChange={(e) => setCheckSymbol(e.target.value)} style={{ ...button, width: 260, marginBottom: 10 }} />
            <div style={{ display: 'grid', gap: 6 }} className="tabular-nums">
              {monitor.recentAudit
                .filter((r) => !checkSymbol.trim() || r.symbol.toUpperCase().includes(checkSymbol.trim().toUpperCase()))
                .slice(0, 25)
                .map((r, i) => (
                  <div key={`${r.symbol}-${i}`} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: 8, borderRadius: 6, backgroundColor: 'var(--bg-elevated)', fontSize: '0.8125rem' }}>
                    <span><strong style={{ fontWeight: 500 }}>{r.symbol}</strong> · <span style={{ color: r.action === 'REJECTED' ? 'var(--bearish)' : 'var(--bullish)' }}>{r.action}</span></span>
                    <span style={{ color: 'var(--text-secondary)' }}>{r.reason}</span>
                  </div>
                ))}
            </div>
          </Card>
        </>
      )}

      {tab === 'COMPARISON' && (
        <Card title="Closed trades by who made them" subtitle={`${book?.account.name ?? 'No portfolio'} · after charges`}>
          <Table columns={[['Source', true], ['Trades'], ['Wins'], ['Win rate'], ['Charges'], ['Average'], ['Net P&L']]} empty={closed.length ? null : 'No closed trades yet.'}>
            {groups.map((g) => (
              <tr key={g.label} style={line}>
                <td style={{ ...cell(false), fontWeight: 500 }}>{g.label}</td>
                <td style={cell()}>{g.trades}</td>
                <td style={cell()}>{g.wins}</td>
                <td style={cell()}>{g.trades ? `${g.winRate.toFixed(1)}%` : '—'}</td>
                <td style={cell()}>{money(g.charges)}</td>
                <td style={cell()}>{g.trades ? signed(g.expectancy) : '—'}</td>
                <td style={{ ...cell(), color: tone(g.netPnl), fontWeight: 500 }}>{signed(g.netPnl)}</td>
              </tr>
            ))}
          </Table>
        </Card>
      )}

      {tab === 'SETTINGS' && (
        <>
          <Card title="Limits" subtitle="Apply to every portfolio. New buys are refused beyond them.">
            <form style={{ ...row, alignItems: 'end' }} onSubmit={(e) => { e.preventDefault(); saveLimits(); }}>
              <label style={{ display: 'grid', gap: 4, fontSize: '0.8125rem' }}>Most open positions
                <input type="number" min={1} max={50} required value={maxOpen} onChange={(e) => setMaxOpen(e.target.value)} style={{ ...button, width: 160 }} />
              </label>
              <label style={{ display: 'grid', gap: 4, fontSize: '0.8125rem' }}>Daily loss limit (₹)
                <input type="number" min={100} required value={lossLimit} onChange={(e) => setLossLimit(e.target.value)} style={{ ...button, width: 160 }} />
              </label>
              <label style={{ display: 'grid', gap: 4, fontSize: '0.8125rem' }}>Auto-trade capital cap (₹)
                <input type="number" min={0} placeholder="No cap" value={autoCapital} onChange={(e) => setAutoCapital(e.target.value)} style={{ ...button, width: 180 }} />
              </label>
              <label style={{ display: 'grid', gap: 4, fontSize: '0.8125rem' }}>Most auto trades a day
                <input type="number" min={0} max={100} placeholder="No limit" value={maxTrades} onChange={(e) => setMaxTrades(e.target.value)} style={{ ...button, width: 160 }} />
              </label>
              <button type="submit" style={button} disabled={busy || !risk}>Save limits</button>
            </form>
            {risk && book && (
              <div style={{ ...muted, marginTop: 10 }} className="tabular-nums">
                {book.account.name}: {book.rows.length} of {risk.maxOpenPositions} positions open, {signed(bookedToday)} booked today.
              </div>
            )}
          </Card>
          <Card title="Server auto-trade" subtitle={book?.account.name ?? 'No portfolio'}>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: '0.8125rem' }}>
              <input
                type="checkbox"
                disabled={busy || !book}
                checked={Boolean(book?.account.autoTrade)}
                onChange={(e) => {
                  const enabled = e.target.checked;
                  if (!book) return;
                  void run(async () => {
                    await apiClient.setPaperAutoTrade(book.account.id, { enabled });
                    return enabled ? 'Server auto-trade is on.' : 'Server auto-trade is off.';
                  });
                }}
              />
              Keep buying while this app is closed
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.8125rem', marginTop: 8 }}>
              <input
                type="checkbox"
                disabled={busy || !book}
                checked={Boolean(book?.account.approvalRequired)}
                onChange={(e) => {
                  const approval = e.target.checked;
                  if (!book) return;
                  void run(async () => {
                    await apiClient.setPaperAutoTrade(book.account.id, { approval });
                    return approval ? 'Auto-trade will ask before buying.' : 'Auto-trade buys without asking.';
                  });
                }}
              />
              Ask me before every auto-trade buy
            </label>
            <div style={{ ...row, fontSize: '0.8125rem', marginTop: 8 }}>
              <label htmlFor="price-wait">When only the price is wrong</label>
              <select
                id="price-wait"
                style={button}
                disabled={busy || !book}
                value={book?.account.priceWait ?? 'OFF'}
                onChange={(e) => {
                  const priceWait = e.target.value as PriceWaitMode;
                  if (!book) return;
                  void run(async () => {
                    await apiClient.setPaperAutoTrade(book.account.id, { priceWait });
                    return priceWait === 'OFF' ? 'Such setups are skipped.' : 'Such setups now wait for their price.';
                  });
                }}
              >
                <option value="OFF">Skip the setup</option>
                <option value="RANGE">Wait for a price range</option>
                <option value="FIXED">Wait for the exact entry price</option>
              </select>
              {book?.account.priceWait === 'RANGE' && (
                <>
                  <label htmlFor="price-band">Range ± %</label>
                  <select
                    id="price-band"
                    style={button}
                    disabled={busy}
                    value={book.account.priceWaitBand ?? 0.5}
                    onChange={(e) => {
                      const priceWaitBand = Number(e.target.value);
                      void run(async () => {
                        await apiClient.setPaperAutoTrade(book.account.id, { priceWaitBand });
                        return `Buys within ${priceWaitBand}% of the entry price.`;
                      });
                    }}
                  >
                    {[0.25, 0.5, 1, 2].map((v) => <option key={v} value={v}>{v}</option>)}
                  </select>
                </>
              )}
            </div>
            <div style={{ ...muted, marginTop: 8 }}>
              Every 3 minutes in market hours the server rescans and may open up to 2 virtual trades, within the limits above. No real orders.
            </div>
          </Card>
          <Card title="What auto-trade may buy" subtitle={book?.account.name ?? 'No portfolio'}>
            <div style={row}>
              {INSTRUMENTS.map(([value, label]) => (
                <button key={value} type="button" disabled={busy || !book} aria-pressed={instruments.includes(value)} style={chip(instruments.includes(value))} onClick={() => toggleInstrument(instruments, value)}>
                  {instruments.includes(value) ? '✓ ' : ''}{label}
                </button>
              ))}
            </div>
            <div style={{ ...muted, marginTop: 10 }}>
              Auto-trade is switched on in <Link href="/paper-trading" style={{ color: 'var(--text-primary)', textDecoration: 'underline' }}>Paper Trading</Link> and runs while that page is open, or from the server with the switch above.
            </div>
          </Card>
        </>
      )}

      {selectedSetup && (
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
          <div style={{ width: '100%', maxWidth: 560 }}>
            <Card
              title={`Analysis (${selectedSetup.score}/100) · ${selectedSetup.symbol}`}
              subtitle={`${selectedSetup.direction} · ${selectedSetup.strategyType} · R:R ${selectedSetup.riskReward}:1`}
            >
              <div style={{ display: 'grid', gap: 12, fontSize: '0.8125rem' }} className="tabular-nums">
                <div style={{ padding: 12, borderRadius: 8, backgroundColor: 'var(--bg-elevated)', display: 'grid', gap: 4 }}>
                  <div style={{ fontWeight: 500 }}>Entry, SL &amp; Targets</div>
                  <div>Entry ₹{selectedSetup.entryZone.min}–₹{selectedSetup.entryZone.max} · SL ₹{selectedSetup.stopLoss} · T ₹{selectedSetup.targets.join(' / ₹')}</div>
                </div>
                <div style={{ padding: 12, borderRadius: 8, backgroundColor: 'var(--bg-elevated)', display: 'grid', gap: 4 }}>
                  <div style={{ fontWeight: 500 }}>Evidence &amp; Rationale</div>
                  {selectedSetup.rationale.map((line) => (
                    <div key={line} style={{ color: 'var(--text-secondary)' }}>• {line}</div>
                  ))}
                </div>
                <div style={{ color: 'var(--warning)' }}>
                  Invalidation: {selectedSetup.invalidationCondition}
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedSetup(null)}
                  style={{ height: 34, padding: '0 14px', borderRadius: 8, border: '1px solid var(--border-subtle)', backgroundColor: 'transparent', color: 'var(--text-primary)', justifySelf: 'start' }}
                >
                  Close
                </button>
              </div>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
