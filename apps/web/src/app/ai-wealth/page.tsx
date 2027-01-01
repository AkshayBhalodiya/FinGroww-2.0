'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { futureValue, planPortfolio, PlanStyle, CapBand, LongTermPickDto, LongTermPicksDto, LongTermRecordDto, LongTermZone, SetupDirection } from '@atp/types';
import { Card, ErrorState, LoadingState } from '../../components/ui/Primitives';
import { apiClient, submitOrderWithConfirm } from '../../lib/api';
import { Book, loadBook } from '../../lib/book';
import { stats } from '../../lib/performance';

const SOURCE = 'AI - Wealth';
type Tab = 'PICKS' | 'SHEET' | 'PLAN' | 'RECORD' | 'SIP' | 'MINE';
type Sort = 'score' | 'return1y' | 'offHigh' | 'volatility';

const TABS: Array<[Tab, string]> = [['PICKS', 'Ranked stocks'], ['SHEET', 'Stock sheet'], ['PLAN', 'Portfolio planner'], ['RECORD', 'Past picks'], ['SIP', 'SIP calculator'], ['MINE', 'My long-term buys']];
const ZONES: Record<LongTermZone, string> = { NEAR_HIGH: 'Near 52-week high', PULLBACK: 'Pullback in an uptrend', BELOW_AVERAGE: 'Below 200-day average' };
const SIZES: Record<CapBand, string> = { LARGE: 'Large cap', MID: 'Mid cap', SMALL: 'Small cap' };
const SORTS: Array<[Sort, string]> = [['score', 'Highest score'], ['return1y', 'Highest 1-year return'], ['offHigh', 'Furthest below high'], ['volatility', 'Steadiest first']];

const fmt2 = (n: number) => n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const money = (n: number) => `${n < 0 ? '-' : ''}₹${fmt2(Math.abs(n))}`;
const percent = (n: number | null) => (n === null ? '—' : `${n > 0 ? '+' : ''}${n.toFixed(1)}%`);
const tone = (n: number | null) => (!n ? 'var(--text-primary)' : n > 0 ? 'var(--bullish)' : 'var(--bearish)');

const button = { height: 32, padding: '0 12px', borderRadius: 8, border: '1px solid var(--border-subtle)', backgroundColor: 'var(--bg-elevated)', color: 'var(--text-primary)', fontSize: '0.8125rem' } as const;
const chip = (on: boolean) => ({ ...button, borderColor: on ? 'var(--border-strong)' : 'var(--border-subtle)', backgroundColor: on ? 'var(--bg-elevated)' : 'transparent', color: on ? 'var(--text-primary)' : 'var(--text-secondary)' }) as const;
const table = { width: '100%', borderCollapse: 'collapse', fontSize: '0.8125rem', whiteSpace: 'nowrap' } as const;
const line = { borderBottom: '1px solid var(--border-subtle)' } as const;
const cell = (right = true) => ({ padding: 8, textAlign: right ? 'right' : 'left' }) as const;
const muted = { color: 'var(--text-muted)', fontSize: '0.8125rem' } as const;
const row = { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' } as const;
const grid = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 12 } as const;

function Tile({ label, value, note, color }: { label: string; value: string; note?: string; color?: string }) {
  return (
    <div style={{ padding: 14, borderRadius: 12, backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}>
      <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>{label}</div>
      <div style={{ fontSize: '1.25rem', fontWeight: 500, color }}>{value}</div>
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

function PastPicks() {
  const [rows, setRows] = useState<LongTermRecordDto[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiClient.getLongTermRecord().then((r) => setRows(r.data)).catch((err) => setError((err as Error).message));
  }, []);

  if (error) return <ErrorState message={error} />;
  if (!rows) return <LoadingState label="Reading past picks" />;
  const moved = rows.flatMap((r) => (r.changePercent === null ? [] : [r.changePercent]));
  const average = moved.length ? moved.reduce((a, b) => a + b, 0) / moved.length : 0;
  const pct = (n: number) => `${n > 0 ? '+' : ''}${n.toFixed(2)}%`;
  const colour = (n: number) => (n > 0 ? 'var(--bullish)' : n < 0 ? 'var(--bearish)' : 'var(--text-primary)');
  return (
    <Card
      title={`Past picks (${rows.length})`}
      subtitle={moved.length ? `${moved.filter((n) => n > 0).length} of ${moved.length} above their price then · ${pct(average)} on average` : 'The ten best ranked stocks at each trading day\'s close'}
    >
      <Table columns={[['Picked on', true], ['Stock', true], ['Score'], ['Price then'], ['Price now'], ['Change']]} empty={rows.length ? null : 'Nothing recorded yet. The server records the list after 16:00 IST on each trading day it is running.'}>
        {rows.map((r) => (
          <tr key={`${r.day}-${r.symbol}`} style={line}>
            <td style={cell(false)}>{r.day}</td>
            <td style={{ ...cell(false), fontWeight: 500 }} title={r.name}>{r.symbol}</td>
            <td style={cell()}>{r.score}</td>
            <td style={cell()}>{r.price.toFixed(2)}</td>
            <td style={cell()}>{r.priceNow === null ? '—' : r.priceNow.toFixed(2)}</td>
            <td style={{ ...cell(), color: colour(r.changePercent ?? 0) }}>{r.changePercent === null ? '—' : pct(r.changePercent)}</td>
          </tr>
        ))}
      </Table>
      <div style={{ ...muted, marginTop: 10 }}>Price change only: no dividends, and no comparison with an index. A split or bonus after the pick shows as a false fall.</div>
    </Card>
  );
}

function NumberField({ label, value, onChange, min = 0, step = 1 }: { label: string; value: number; onChange: (n: number) => void; min?: number; step?: number }) {
  return (
    <label style={{ display: 'grid', gap: 4, fontSize: '0.8125rem', color: 'var(--text-secondary)' }}>
      {label}
      <input type="number" min={min} step={step} value={value || ''} onChange={(e) => onChange(Math.max(0, Number(e.target.value) || 0))} style={button} />
    </label>
  );
}

function Calculator() {
  const [monthly, setMonthly] = useState(25_000);
  const [lumpsum, setLumpsum] = useState(0);
  const [years, setYears] = useState(5);
  const [rate, setRate] = useState(12);
  const value = futureValue({ monthly, lumpsum, years, rate });
  const invested = monthly * years * 12 + lumpsum;
  return (
    <Card title="SIP calculator" subtitle="Arithmetic on the rate you type in; no return is promised">
      <div style={{ display: 'grid', gap: 12 }} className="tabular-nums">
        <div style={grid}>
          <NumberField label="Monthly amount (₹)" value={monthly} onChange={setMonthly} step={1000} />
          <NumberField label="One-time amount (₹)" value={lumpsum} onChange={setLumpsum} step={10000} />
          <NumberField label="Years" value={years} onChange={(n) => setYears(Math.min(40, n))} />
          <NumberField label="Assumed yearly return (%)" value={rate} onChange={(n) => setRate(Math.min(40, n))} />
        </div>
        <div style={grid}>
          <Tile label="You put in" value={money(invested)} />
          <Tile label="Growth at that rate" value={money(value - invested)} />
          <Tile label="Value at the end" value={money(value)} />
        </div>
      </div>
    </Card>
  );
}

const STYLES: Array<[PlanStyle, string]> = [['CONSERVATIVE', 'Conservative: large companies'], ['BALANCED', 'Balanced: large and mid'], ['GROWTH', 'Growth: any size']];

/** How a sum could be split over the ranked stocks today. The future figures use rates the user assumes. */
function Planner({ picks, busy, canBuy, onBuy }: { picks: LongTermPickDto[]; busy: boolean; canBuy: boolean; onBuy: (pick: LongTermPickDto, quantity: number) => void }) {
  const [capital, setCapital] = useState(500_000);
  const [monthly, setMonthly] = useState(0);
  const [years, setYears] = useState(3);
  const [maxPct, setMaxPct] = useState(10);
  const [style, setStyle] = useState<PlanStyle>('BALANCED');
  const [rates, setRates] = useState({ low: 6, middle: 12, high: 18 });
  const plan = planPortfolio(picks, { capital, maxPct, style });
  const putIn = capital + monthly * years * 12;
  const scenarios: Array<[keyof typeof rates, string]> = [['low', 'Low case'], ['middle', 'Middle case'], ['high', 'High case']];

  return (
    <div style={{ display: 'grid', gap: 16 }} className="tabular-nums">
      <Card title="Portfolio planner" subtitle="Equal parts of your money in the best ranked stocks, in whole shares. Nothing is bought until you press Buy.">
        <div style={{ display: 'grid', gap: 12 }}>
          <div style={grid}>
            <NumberField label="Money to invest now (₹)" value={capital} onChange={setCapital} step={10000} />
            <NumberField label="Added monthly (₹, for the projection)" value={monthly} onChange={setMonthly} step={1000} />
            <NumberField label="Years" value={years} onChange={(n) => setYears(Math.min(15, n))} />
            <NumberField label="Most in one stock (%)" value={maxPct} onChange={(n) => setMaxPct(Math.min(100, n))} />
            <label style={{ display: 'grid', gap: 4, fontSize: '0.8125rem', color: 'var(--text-secondary)' }}>Risk style
              <select value={style} onChange={(e) => setStyle(e.target.value as PlanStyle)} style={button}>
                {STYLES.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
              </select>
            </label>
          </div>
          <Table columns={[['Stock', true], ['Score'], ['Price'], ['Shares'], ['Amount'], ['']]} empty={plan.rows.length ? null : 'No ranked stock fits this plan. Raise the amount or the share per stock.'}>
            {plan.rows.map((p) => (
              <tr key={p.symbol} style={line}>
                <td style={{ ...cell(false), fontWeight: 500 }}>{p.symbol}<div style={{ ...muted, fontSize: '0.75rem' }}>{p.sector}{p.capBand ? ` · ${SIZES[p.capBand]}` : ''}</div></td>
                <td style={cell()}>{p.score}</td>
                <td style={cell()}>{money(p.lastPrice)}</td>
                <td style={cell()}>{p.quantity}</td>
                <td style={cell()}>{money(p.amount)}</td>
                <td style={cell()}><button type="button" style={button} aria-label={`Buy ${p.quantity} ${p.symbol}`} disabled={busy || !canBuy} onClick={() => onBuy(p, p.quantity)}>Buy</button></td>
              </tr>
            ))}
          </Table>
          <div style={muted}>{plan.rows.length} stocks · {money(plan.invested)} placed · {money(plan.left)} left over, at the prices in the ranking.</div>
        </div>
      </Card>
      <Card title="What it could grow to" subtitle="Arithmetic on yearly rates you type in. They are your assumptions, not a forecast for these stocks.">
        <div style={grid}>
          {scenarios.map(([key, label]) => (
            <div key={key} style={{ display: 'grid', gap: 8 }}>
              <NumberField label={`${label}, % a year`} value={rates[key]} onChange={(n) => setRates({ ...rates, [key]: Math.min(40, n) })} />
              <Tile label={`${label} after ${years} years`} value={money(futureValue({ monthly, lumpsum: capital, years, rate: rates[key] }))} note={`You put in ${money(putIn)}`} />
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}

export default function AiWealthPage() {
  const [tab, setTab] = useState<Tab>('PICKS');
  const [data, setData] = useState<LongTermPicksDto | null>(null);
  const [book, setBook] = useState<Book | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sector, setSector] = useState('ALL');
  const [zone, setZone] = useState<'ALL' | LongTermZone>('ALL');
  const [size, setSize] = useState<'ALL' | CapBand>('ALL');
  const [sort, setSort] = useState<Sort>('score');
  const [niftyOnly, setNiftyOnly] = useState(false);
  const [top, setTop] = useState(20);
  const [picked, setPicked] = useState<string | null>(null);
  const [amount, setAmount] = useState(25_000);
  const [stopPct, setStopPct] = useState(0);

  const loadAccount = useCallback(async () => {
    const accounts = (await apiClient.listPaperAccounts()).data;
    const saved = window.localStorage.getItem('atp_active_paper_account');
    const account = accounts.find((a) => a.id === saved) ?? accounts[0];
    setBook(account ? await loadBook(account) : null);
  }, []);

  useEffect(() => {
    apiClient.getLongTermPicks().then((r) => setData(r.data)).catch((err) => setError((err as Error).message));
    loadAccount().catch((err) => setError((err as Error).message));
    const timer = setInterval(() => void loadAccount().catch(() => {}), 15_000);
    return () => clearInterval(timer);
  }, [loadAccount]);

  async function buy(pick: LongTermPickDto, shares?: number) {
    if (!book) return;
    setBusy(true);
    setMessage(null);
    try {
      const price = (await apiClient.getPaperQuote(pick.symbol)).data.price;
      const quantity = shares ?? Math.floor(amount / price);
      if (quantity < 1) throw new Error(`${money(amount)} does not buy one share of ${pick.symbol} at ${money(price)}.`);
      const res = await submitOrderWithConfirm({
        accountId: book.account.id,
        symbol: pick.symbol,
        side: SetupDirection.BUY,
        orderType: 'MARKET',
        quantity,
        requestedPrice: price,
        stopLoss: stopPct > 0 ? Math.round(price * (1 - stopPct / 100) * 100) / 100 : undefined,
        clientOrderId: `wealth-${pick.symbol}-${Date.now()}`,
      });
      setMessage(`${res.data.status}: ${pick.symbol} x${res.data.quantity} at ${money(res.data.fillPrice ?? price)}`);
      await loadAccount();
    } catch (err) {
      setMessage((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const all = data?.picks ?? [];
  const sectors = [...new Set(all.map((p) => p.sector))].sort();
  const matching = all
    .filter((p) => (sector === 'ALL' || p.sector === sector) && (zone === 'ALL' || p.zone === zone) && (size === 'ALL' || p.capBand === size) && (!niftyOnly || p.nifty50))
    .sort((a, b) => (sort === 'offHigh' || sort === 'volatility' ? a[sort] - b[sort] : b[sort] - a[sort]));
  const shown = matching.slice(0, top);
  const sheet = all.find((p) => p.symbol === picked) ?? shown[0];

  const sourceOf = (symbol: string) => book?.orders.find((o) => o.symbol === symbol && o.side === 'BUY' && o.status === 'FILLED')?.source;
  const open = (book?.rows ?? []).filter((r) => sourceOf(r.symbol) === SOURCE);
  const closed = (book?.closed ?? []).filter((t) => t.strategy === SOURCE);
  const booked = stats(closed);
  const invested = open.reduce((total, r) => total + r.invested, 0);
  const openPnl = open.reduce((total, r) => total + r.pnl, 0);

  const select = (label: string, value: string, onChange: (v: string) => void, options: Array<[string, string]>) => (
    <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} style={button}>
      {options.map(([key, text]) => <option key={key} value={key}>{text}</option>)}
    </select>
  );

  const buyControls = (
    <div style={{ ...row, alignItems: 'end' }}>
      <NumberField label="Amount per buy (₹)" value={amount} onChange={setAmount} step={5000} />
      <NumberField label="Stop-loss below price (%, 0 = none)" value={stopPct} onChange={(n) => setStopPct(Math.min(50, n))} />
      <span style={muted}>{book ? `${book.account.name} · balance ${money(book.account.cashBalance)}` : 'Create a portfolio to buy.'}</span>
    </div>
  );

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 16 }}>
      <div>
        <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginBottom: 4 }}>Home &rsaquo; AI - Wealth</div>
        <h1 style={{ margin: 0, fontSize: '1.75rem', fontWeight: 500 }}>AI - Wealth</h1>
        <div style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)', marginTop: 4 }}>
          F&amp;O stocks ranked on their daily price record. Company accounts (profit, debt, valuation) are not looked at.
        </div>
      </div>

      {message && <div role="status" style={{ padding: '10px 12px', borderRadius: 8, border: '1px solid var(--border-strong)', fontSize: '0.8125rem' }}>{message}</div>}
      {error && <ErrorState message={error} />}

      <div style={row}>
        {TABS.map(([key, label]) => (
          <button key={key} type="button" aria-pressed={tab === key} style={chip(tab === key)} onClick={() => setTab(key)}>{label}</button>
        ))}
      </div>

      {(tab === 'PICKS' || tab === 'SHEET' || tab === 'PLAN') && !data && !error && <LoadingState label="Measuring price history; the first run can take a minute" />}

      {tab === 'PICKS' && data && (
        <Card title={`Ranked stocks (${matching.length})`} subtitle={`${data.source}${data.label ? ` · ${data.label}` : ''} · ${data.skipped} left out for short or doubtful history`}>
          <div style={{ display: 'grid', gap: 12 }}>
            <div style={row}>
              {select('Sector', sector, setSector, [['ALL', 'All sectors'], ...sectors.map((s): [string, string] => [s, s])])}
              {all.some((p) => p.capBand) && select('Company size', size, (v) => setSize(v as 'ALL' | CapBand), [['ALL', 'All sizes'], ...Object.entries(SIZES)])}
              {select('Zone', zone, (v) => setZone(v as 'ALL' | LongTermZone), [['ALL', 'All price zones'], ...Object.entries(ZONES)])}
              {select('Sort', sort, (v) => setSort(v as Sort), SORTS)}
              {select('How many', String(top), (v) => setTop(Number(v)), [['10', 'Top 10'], ['20', 'Top 20'], ['50', 'Top 50']])}
              <label style={{ ...row, fontSize: '0.8125rem' }}><input type="checkbox" checked={niftyOnly} onChange={(e) => setNiftyOnly(e.target.checked)} />NIFTY 50 only</label>
            </div>
            {buyControls}
            <Table columns={[['Stock', true], ['Score'], ['Price'], ['1 year'], ['Per year'], ['From 52w high'], ['Vs 200-day'], ['Volatility'], ['Zone', true], ['']]} empty={shown.length ? null : 'No stock matches these filters.'}>
              {shown.map((p) => (
                <tr key={p.symbol} style={line}>
                  <td style={cell(false)}>
                    <button type="button" onClick={() => { setPicked(p.symbol); setTab('SHEET'); }} style={{ background: 'none', border: 'none', padding: 0, color: 'var(--text-primary)', fontWeight: 500, textDecoration: 'underline' }}>{p.symbol}</button>
                    <div style={{ ...muted, fontSize: '0.75rem' }}>{p.sector}{p.capBand ? ` · ${SIZES[p.capBand]}` : ''}</div>
                  </td>
                  <td style={{ ...cell(), fontWeight: 500 }}>{p.score}</td>
                  <td style={cell()}>{money(p.lastPrice)}</td>
                  <td style={{ ...cell(), color: tone(p.return1y) }}>{percent(p.return1y)}</td>
                  <td style={{ ...cell(), color: tone(p.cagr) }}>{percent(p.cagr)}</td>
                  <td style={cell()}>{percent(p.offHigh)}</td>
                  <td style={{ ...cell(), color: tone(p.aboveAverage) }}>{percent(p.aboveAverage)}</td>
                  <td style={cell()}>{p.volatility.toFixed(0)}%</td>
                  <td style={cell(false)}>{ZONES[p.zone]}</td>
                  <td style={cell()}><button type="button" style={button} aria-label={`Buy ${p.symbol}`} disabled={busy || !book} onClick={() => void buy(p)}>Buy</button></td>
                </tr>
              ))}
            </Table>
          </div>
        </Card>
      )}

      {tab === 'SHEET' && data && (!sheet ? <div style={muted}>No stock to show.</div> : (
        <Card title={`${sheet.symbol} · ${sheet.name}`} subtitle={`${sheet.sector}${sheet.capBand ? ` · ${SIZES[sheet.capBand]}` : ''}${sheet.nifty50 ? ' · NIFTY 50' : ''} · ${ZONES[sheet.zone]}`}>
          <div style={{ display: 'grid', gap: 12 }} className="tabular-nums">
            {select('Stock', sheet.symbol, setPicked, [...all].sort((a, b) => a.symbol.localeCompare(b.symbol)).map((p): [string, string] => [p.symbol, p.symbol]))}
            <div style={grid}>
              <Tile label="Score" value={`${sheet.score} / 100`} />
              <Tile label="Trend" value={`${sheet.parts.trend} / 25`} note={`${percent(sheet.aboveAverage)} vs 200-day average`} />
              <Tile label="Growth" value={`${sheet.parts.growth} / 25`} note={sheet.cagr === null ? `1 year ${percent(sheet.return1y)}` : `${percent(sheet.cagr)} a year over ${sheet.years} years`} />
              <Tile label="Steadiness" value={`${sheet.parts.steadiness} / 25`} note={`${sheet.volatility.toFixed(1)}% yearly volatility`} />
              <Tile label="Drawdown" value={`${sheet.parts.drawdown} / 25`} note={`Worst fall ${percent(sheet.maxDrawdown)}`} />
              <Tile label="Price" value={money(sheet.lastPrice)} note={`52-week high ${money(sheet.high52)} (${percent(sheet.offHigh)})`} />
            </div>
            <div style={muted}>Past prices describe what happened; they do not say what happens next. Read the company&apos;s results before investing.</div>
            {buyControls}
            <div style={row}>
              <button type="button" style={button} disabled={busy || !book} onClick={() => void buy(sheet)}>Paper buy {sheet.symbol}</button>
              <Link href={`/chart/${encodeURIComponent(sheet.symbol)}`} style={{ ...button, textDecoration: 'none', display: 'inline-flex', alignItems: 'center' }}>Open chart</Link>
              <Link href="/news" style={{ ...button, textDecoration: 'none', display: 'inline-flex', alignItems: 'center' }}>News</Link>
            </div>
          </div>
        </Card>
      ))}

      {tab === 'PLAN' && data && <Planner picks={data.picks} busy={busy} canBuy={Boolean(book)} onBuy={(pick, quantity) => void buy(pick, quantity)} />}

      {tab === 'RECORD' && <PastPicks />}

      {tab === 'SIP' && <Calculator />}

      {tab === 'MINE' && (
        <>
          <div style={grid} className="tabular-nums">
            <Tile label="Invested now" value={money(invested)} note={`${open.length} holdings`} />
            <Tile label="Open P&L" value={money(openPnl)} color={tone(openPnl)} />
            <Tile label="Booked P&L" value={money(booked.netPnl)} color={tone(booked.netPnl)} note={`${booked.wins}W / ${booked.losses}L`} />
          </div>
          <Card title={`Holdings bought here (${open.length})`}>
            <Table columns={[['Stock', true], ['Qty'], ['Buy price'], ['Price now'], ['Open P&L']]} empty={open.length ? null : 'Nothing bought from this page is held.'}>
              {open.map((r) => (
                <tr key={r.symbol} style={line}>
                  <td style={{ ...cell(false), fontWeight: 500 }}>{r.symbol}</td>
                  <td style={cell()}>{r.quantity}</td>
                  <td style={cell()}>{money(r.average)}</td>
                  <td style={cell()}>{r.price === undefined ? '—' : money(r.price)}</td>
                  <td style={{ ...cell(), color: tone(r.pnl) }}>{r.price === undefined ? '—' : money(r.pnl)}</td>
                </tr>
              ))}
            </Table>
            <div style={{ marginTop: 12, fontSize: '0.8125rem' }}><Link href="/holdings" style={{ color: 'var(--text-primary)', textDecoration: 'underline' }}>Sell in Holdings</Link></div>
          </Card>
        </>
      )}
    </div>
  );
}
