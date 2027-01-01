'use client';

import { useCallback, useEffect, useState } from 'react';
import { RejectionItem, RejectionTotals } from '@atp/api-client';
import { Card, ErrorState, LoadingState } from '../../components/ui/Primitives';
import { apiClient } from '../../lib/api';
import { downloadTable } from '../../lib/download';

type Report = Awaited<ReturnType<typeof apiClient.getRejectionBacktrack>>['data'];
type Group = Report['byGate'][number];
type Verdict = RejectionItem['verdict'];

const PERIODS: Array<[number, string]> = [[1, 'Last 24 hours'], [7, '7 days'], [30, '30 days'], [90, '90 days']];
const SERVICE: Record<string, string> = { DIRECTIONAL: 'Directional', SWING: 'Swing', POSITIONAL: 'Positional', ZTH: 'AI - ZTH', COMEBACK: 'ComeBack' };
const VERDICT: Record<Verdict, [string, string]> = {
  SAVED_LOSS: ['Saved a loss', 'var(--bullish)'],
  MISSED_WINNER: ['Missed a winner', 'var(--warning)'],
  NEUTRAL: ['Neither level', 'var(--text-secondary)'],
  PENDING: ['Still running', 'var(--text-secondary)'],
  NO_DATA: ['No candles yet', 'var(--text-muted)'],
};
const GATE: Record<string, string> = {
  RSI_EXHAUSTED: 'RSI exhausted',
  CLIMAX_EXTENDED: 'Move over-extended',
  CHART_RESISTANCE_AHEAD: 'Level blocks target',
  MACD_OPPOSING: 'MACD against',
  LOW_VOLATILITY: 'Too quiet',
  RR_BELOW_MIN: 'Reward below risk',
  HISTORY_CHECK: 'Weak history',
  OPTION_CONTRACT: 'No option contract',
  DAILY_LIMIT: 'Daily trade limit',
  LOSS_STOP: 'Loss limit reached',
  EXPIRY_OFF: 'Expiry day off',
  BUDGET: 'Budget below one lot',
  CASH_FLOOR: 'Cash floor',
  CAPITAL_CAP: 'Capital cap',
  OPEN_LEGS: 'Open leg limit',
  COOLING: 'Wait after an exit',
  ORDER_REFUSED: 'Order refused',
};

const fmt2 = (n: number) => n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const rValue = (n: number) => `${n > 0 ? '+' : ''}${fmt2(n)}R`;
const accuracy = (t: RejectionTotals) => (t.accuracyPercent === null ? '—' : `${fmt2(t.accuracyPercent)}%`);
const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
const dayLabel = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString('en-IN', { timeZone: 'UTC', day: '2-digit', month: 'short', year: 'numeric' });
// Above zero the refused trades would have made money, so the filters cost us.
const netTone = (n: number) => (n > 0 ? 'var(--warning)' : n < 0 ? 'var(--bullish)' : 'var(--text-primary)');

const button = { height: 32, padding: '0 12px', borderRadius: 8, border: '1px solid var(--border-subtle)', backgroundColor: 'var(--bg-elevated)', color: 'var(--text-primary)', fontSize: '0.8125rem' } as const;
const chip = (on: boolean) => ({ ...button, borderColor: on ? 'var(--border-strong)' : 'var(--border-subtle)', backgroundColor: on ? 'var(--bg-elevated)' : 'transparent', color: on ? 'var(--text-primary)' : 'var(--text-secondary)' }) as const;
const table = { width: '100%', borderCollapse: 'collapse', fontSize: '0.8125rem', whiteSpace: 'nowrap' } as const;
const line = { borderBottom: '1px solid var(--border-subtle)' } as const;
const cell = (left = false) => ({ padding: 8, textAlign: left ? 'left' : 'right' }) as const;
const muted = { color: 'var(--text-muted)', fontSize: '0.8125rem' } as const;
const row = { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' } as const;

function Tile({ label, value, note, color }: { label: string; value: string; note: string; color?: string }) {
  return (
    <div style={{ padding: 16, borderRadius: 12, backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}>
      <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>{label}</div>
      <div style={{ fontSize: '1.375rem', fontWeight: 500, color }}>{value}</div>
      <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{note}</div>
    </div>
  );
}

function Table({ columns, children }: { columns: string[]; children: React.ReactNode }) {
  return (
    <div style={{ overflowX: 'auto' }}>
      <table style={table} className="tabular-nums">
        <thead>
          <tr style={{ ...line, color: 'var(--text-secondary)' }}>
            {columns.map((c, i) => <th key={c} style={{ ...cell(i === 0), fontWeight: 500 }}>{c}</th>)}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

function GroupTable({ first, groups, name }: { first: string; groups: Group[]; name: (key: string) => string }) {
  return (
    <Table columns={[first, 'Total', 'Saved', 'Missed', 'Neither', 'Open', 'Accuracy', 'Saved R', 'Missed R', 'Net if taken']}>
      {groups.map((g) => (
        <tr key={g.name} style={line}>
          <td style={{ ...cell(true), fontWeight: 500 }}>{name(g.name)}</td>
          <td style={cell()}>{g.total}</td>
          <td style={cell()}>{g.savedLoss}</td>
          <td style={cell()}>{g.missedWinner}</td>
          <td style={cell()}>{g.neutral}</td>
          <td style={cell()}>{g.pending + g.noData}</td>
          <td style={cell()}>{accuracy(g)}</td>
          <td style={cell()}>{fmt2(g.savedR)}R</td>
          <td style={cell()}>{fmt2(g.missedR)}R</td>
          <td style={{ ...cell(), color: netTone(g.netR) }}>{rValue(g.netR)}</td>
        </tr>
      ))}
    </Table>
  );
}

function markdown(report: Report) {
  const s = report.summary;
  const rows = (title: string, groups: Group[], name: (key: string) => string) => [
    '', `## ${title}`, '| Name | Total | Saved | Missed | Accuracy | Net R |', '| --- | --- | --- | --- | --- | --- |',
    ...groups.map((g) => `| ${name(g.name)} | ${g.total} | ${g.savedLoss} | ${g.missedWinner} | ${accuracy(g)} | ${rValue(g.netR)} |`),
  ];
  return [
    `# Rejection report — last ${report.days} day(s)`,
    `Generated ${when(report.timestamp)} IST`,
    '',
    `- Rejections: ${s.total} (${s.pending + s.noData} still open)`,
    `- Accuracy: ${accuracy(s)} (${s.savedLoss} losses saved, ${s.missedWinner} winners missed)`,
    `- Saved loss ${fmt2(s.savedR)}R, missed winners ${fmt2(s.missedR)}R, net if taken ${rValue(s.netR)}`,
    ...rows('By scan', report.byService, (k) => SERVICE[k] ?? k),
    ...rows('By gate', report.byGate, (k) => GATE[k] ?? k),
    ...rows('By day', report.byDay, dayLabel),
  ].join('\n');
}

function save(filename: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown;charset=utf-8;' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export default function ReportsPage() {
  const [days, setDays] = useState(30);
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [service, setService] = useState('ALL');
  const [verdict, setVerdict] = useState<Verdict | 'ALL'>('ALL');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setReport((await apiClient.getRejectionBacktrack(days)).data);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not build the report');
    } finally {
      setLoading(false);
    }
  }, [days]);

  useEffect(() => {
    void load();
  }, [load]);

  const items = (report?.items ?? []).filter((i) => (service === 'ALL' || i.service === service) && (verdict === 'ALL' || i.verdict === verdict));

  function downloadCsv() {
    downloadTable(`rejections-${days}d`, 'csv', [
      ['Rejected at', 'Symbol', 'Scan', 'Side', 'Gate', 'Reason', 'Entry', 'Stop', 'Target', 'Verdict', 'Exit', 'R'],
      ...items.map((i) => [i.at, i.symbol, SERVICE[i.service], i.direction, GATE[i.gate] ?? i.gate, i.reason, i.entry, i.stop, i.target, VERDICT[i.verdict][0], i.exit ?? '', i.r]),
    ]);
  }

  const s = report?.summary;

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 20 }}>
      <div style={{ ...row, justifyContent: 'space-between', gap: 12 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: '1.75rem', fontWeight: 500 }}>Rejection report</h1>
          <div style={{ ...muted, color: 'var(--text-secondary)', marginTop: 4 }}>
            Scanner setups replayed on the daily candles that followed; what your AI - ZTH and ComeBack limits turned down, on that day&rsquo;s option prices
          </div>
        </div>
        <div style={row}>
          <button type="button" style={button} disabled={!report?.summary.total} onClick={() => report && save(`rejections-${days}d.md`, markdown(report))}>Download Markdown</button>
          <button type="button" style={button} disabled={!items.length} onClick={downloadCsv}>Download CSV</button>
          <button type="button" style={button} disabled={loading} onClick={() => void load()}>Run again</button>
        </div>
      </div>

      <div style={row}>
        {PERIODS.map(([value, label]) => (
          <button key={value} type="button" style={chip(days === value)} aria-pressed={days === value} onClick={() => setDays(value)}>{label}</button>
        ))}
      </div>

      {loading ? (
        <LoadingState label="Replaying rejections" />
      ) : error ? (
        <ErrorState message={error} />
      ) : !report || !s?.total ? (
        <Card title="Nothing to replay yet">
          <div style={muted}>No setup has been rejected in this period. Radar rejections are recorded on every scan and judged from the next session. Desk refusals are recorded while a desk buys by itself or asks first, and judged after the close.</div>
        </Card>
      ) : (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12 }} className="tabular-nums">
            <Tile label="Rejection accuracy" value={accuracy(s)} note={`${s.savedLoss + s.missedWinner} of ${s.total} decided`} />
            <Tile label="Loss avoided" value={`${fmt2(s.savedR)}R`} note={`${s.savedLoss} hit the stop`} />
            <Tile label="Winners missed" value={`${fmt2(s.missedR)}R`} note={`${s.missedWinner} hit the target`} />
            <Tile label="Net if all were taken" value={rValue(s.netR)} color={netTone(s.netR)} note={s.netR > 0 ? 'the filters cost more than they saved' : s.netR < 0 ? 'the filters saved money' : 'nothing gained or lost'} />
          </div>

          <Card title="By day">
            <GroupTable first="Rejected on" groups={report.byDay} name={dayLabel} />
          </Card>
          <Card title="By scan">
            <GroupTable first="Scan" groups={report.byService} name={(k) => SERVICE[k] ?? k} />
          </Card>
          <Card title="By gate" subtitle="Which check or limit refused it">
            <GroupTable first="Gate" groups={report.byGate} name={(k) => GATE[k] ?? k} />
          </Card>

          <Card title="Each rejection" subtitle="R is the result in multiples of the amount risked to the stop">
            <div style={{ ...row, marginBottom: 12 }}>
              <select aria-label="Filter by scan" value={service} onChange={(e) => setService(e.target.value)} style={button}>
                <option value="ALL">All scans</option>
                {Object.entries(SERVICE).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
              </select>
              <select aria-label="Filter by verdict" value={verdict} onChange={(e) => setVerdict(e.target.value as Verdict | 'ALL')} style={button}>
                <option value="ALL">All verdicts</option>
                {Object.entries(VERDICT).map(([key, [label]]) => <option key={key} value={key}>{label}</option>)}
              </select>
              <span style={muted}>{items.length} shown</span>
            </div>
            {items.length === 0 ? (
              <div style={muted}>Nothing matches these filters.</div>
            ) : (
              <Table columns={['Symbol', 'Rejected', 'Scan', 'Side', 'Reason', 'Entry', 'Stop', 'Target', 'Exit', 'R', 'Verdict']}>
                {items.map((i) => (
                  <tr key={`${i.symbol}-${i.service}-${i.at}`} style={line}>
                    <td style={{ ...cell(true), fontWeight: 500 }}>{i.symbol}</td>
                    <td style={cell()}>{when(i.at)}</td>
                    <td style={cell()}>{SERVICE[i.service]}</td>
                    <td style={cell()}>{i.direction === 'BUY' ? 'Buy' : 'Sell'}</td>
                    <td style={{ ...cell(), whiteSpace: 'normal', minWidth: 220 }}>
                      {GATE[i.gate] ?? i.gate}
                      <div style={{ ...muted, fontSize: '0.75rem' }}>{i.reason}</div>
                    </td>
                    <td style={cell()}>{fmt2(i.entry)}</td>
                    <td style={cell()}>{fmt2(i.stop)}</td>
                    <td style={cell()}>{fmt2(i.target)}</td>
                    <td style={cell()}>{i.exit === null ? '—' : fmt2(i.exit)}</td>
                    <td style={cell()}>{i.verdict === 'NO_DATA' ? '—' : rValue(i.r)}</td>
                    <td style={{ ...cell(), color: VERDICT[i.verdict][1] }}>{VERDICT[i.verdict][0]}</td>
                  </tr>
                ))}
              </Table>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
