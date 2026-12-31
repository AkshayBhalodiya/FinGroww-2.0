'use client';

import { useEffect, useState } from 'react';
import { PaperOrderDto, SetupItem } from '@atp/types';
import { Card, LoadingState } from '../../components/ui/Primitives';
import { apiClient } from '../../lib/api';

type RiskPreset = 'CONSERVATIVE' | 'MODERATE' | 'AGGRESSIVE';

const PRESETS: Record<RiskPreset, { minOdds: number; slPct: number; riskPct: number; minScore: number }> = {
  CONSERVATIVE: { minOdds: 70, slPct: 12, riskPct: 0.5, minScore: 80 },
  MODERATE: { minOdds: 64, slPct: 15, riskPct: 1.0, minScore: 72 },
  AGGRESSIVE: { minOdds: 58, slPct: 15, riskPct: 2.0, minScore: 65 },
};

export default function AiRadarPage() {
  const [tab, setTab] = useState<'DESK' | 'MONITOR' | 'COMPARISON' | 'SETTINGS'>('DESK');
  const [preset, setPreset] = useState<RiskPreset>('MODERATE');
  const [setups, setSetups] = useState<SetupItem[]>([]);
  const [monitor, setMonitor] = useState<Awaited<ReturnType<typeof apiClient.getRadarMonitor>>['data'] | null>(null);
  const [orders, setOrders] = useState<PaperOrderDto[]>([]);
  const [accountCash, setAccountCash] = useState<number>(0);
  const [accountPnl, setAccountPnl] = useState<number>(0);
  const [accountName, setAccountName] = useState<string>('Main portfolio');
  const [loading, setLoading] = useState(true);
  const [scanning, setScanning] = useState(false);
  const [selectedSetup, setSelectedSetup] = useState<SetupItem | null>(null);
  const [checkSymbol, setCheckSymbol] = useState('');

  async function loadAll() {
    setLoading(true);
    try {
      const [sRes, mRes, accRes] = await Promise.all([
        apiClient.listSetups(),
        apiClient.getRadarMonitor(),
        apiClient.listPaperAccounts().catch(() => ({ data: [] })),
      ]);
      setSetups(sRes.data);
      setMonitor(mRes.data);
      const firstAcc = accRes.data[0];
      if (firstAcc) {
        setAccountCash(firstAcc.cashBalance);
        setAccountPnl(firstAcc.realizedPnl);
        setAccountName(firstAcc.name);
        const oRes = await apiClient.listPaperOrders(firstAcc.id).catch(() => ({ data: [] }));
        setOrders(oRes.data);
      }
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadAll();
  }, []);

  async function onRunScan() {
    setScanning(true);
    try {
      await apiClient.scanLiveSetups();
      await loadAll();
    } finally {
      setScanning(false);
    }
  }

  const cfg = PRESETS[preset];
  const qualified = setups.filter((s) => s.score >= cfg.minScore);

  return (
    <div style={{ display: 'grid', gap: 20 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginBottom: 4 }}>Home &rsaquo; AI Radar</div>
          <h1 style={{ margin: 0, fontSize: '1.75rem', fontWeight: 500 }}>AI Radar</h1>
          <div style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)', marginTop: 4 }}>
            F&amp;O scanner with RSI_EXHAUSTED, CLIMAX_EXTENDED, CHART_RESISTANCE_AHEAD, MACD_OPPOSING &amp; R:R gates
          </div>
        </div>
        <button
          type="button"
          disabled={scanning}
          onClick={() => void onRunScan()}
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
          {scanning ? 'Scanning...' : 'Run Radar Scan'}
        </button>
      </div>

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {(['DESK', 'MONITOR', 'COMPARISON', 'SETTINGS'] as const).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            style={{
              height: 32,
              padding: '0 12px',
              borderRadius: 8,
              border: `1px solid ${tab === t ? 'var(--border-strong)' : 'var(--border-subtle)'}`,
              backgroundColor: tab === t ? 'var(--bg-elevated)' : 'transparent',
              color: tab === t ? 'var(--text-primary)' : 'var(--text-secondary)',
              fontSize: '0.8125rem',
            }}
          >
            {t === 'DESK' ? 'AI Desk' : t === 'MONITOR' ? 'Radar Monitor' : t === 'COMPARISON' ? 'AI vs Manual' : 'Risk Settings'}
          </button>
        ))}
      </div>

      {loading ? (
        <LoadingState label="Loading AI Radar" />
      ) : (
        <>
          {tab === 'DESK' && (
            <>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12 }} className="tabular-nums">
                <div style={{ padding: 16, borderRadius: 12, backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>AVAILABLE BALANCE</div>
                  <div style={{ fontSize: '1.375rem', fontWeight: 500 }}>₹{accountCash.toLocaleString('en-IN', { maximumFractionDigits: 0 })}</div>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{accountName}</div>
                </div>
                <div style={{ padding: 16, borderRadius: 12, backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>TOTAL P&amp;L</div>
                  <div style={{ fontSize: '1.375rem', fontWeight: 500, color: accountPnl >= 0 ? 'var(--bullish)' : 'var(--bearish)' }}>
                    {accountPnl >= 0 ? '+' : ''}₹{accountPnl.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                  </div>
                </div>
                <div style={{ padding: 16, borderRadius: 12, backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>Qualified ({preset})</div>
                  <div style={{ fontSize: '1.375rem', fontWeight: 500, color: 'var(--bullish)' }}>{qualified.length}</div>
                </div>
                <div style={{ padding: 16, borderRadius: 12, backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>Gate Rejections</div>
                  <div style={{ fontSize: '1.375rem', fontWeight: 500, color: 'var(--bearish)' }}>{monitor?.rejected ?? 0}</div>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 3fr) minmax(240px, 1fr)', gap: 16, alignItems: 'start' }}>
              <div style={{ display: 'grid', gap: 16 }}>
              {(() => {
                const todayKey = new Date().toISOString().slice(0, 10);
                const todayExits = orders.filter((o) => o.status === 'FILLED' && o.side === 'SELL' && o.createdAt.startsWith(todayKey));
                if (todayExits.length === 0) return null;
                return (
                  <Card title={`Closed today (${todayExits.length})`} subtitle="Executed exits from today">
                    <div style={{ overflowX: 'auto' }}>
                      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8125rem' }} className="tabular-nums">
                        <thead>
                          <tr style={{ borderBottom: '1px solid var(--border-subtle)', color: 'var(--text-secondary)' }}>
                            <th style={{ padding: 8, textAlign: 'left', fontWeight: 500 }}>TRADE</th>
                            <th style={{ padding: 8, textAlign: 'right', fontWeight: 500 }}>QTY</th>
                            <th style={{ padding: 8, textAlign: 'right', fontWeight: 500 }}>EXIT PRICE</th>
                            <th style={{ padding: 8, textAlign: 'right', fontWeight: 500 }}>REASON</th>
                          </tr>
                        </thead>
                        <tbody>
                          {todayExits.slice(0, 6).map((o) => (
                            <tr key={o.id} style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                              <td style={{ padding: 8, fontWeight: 500 }}>{o.symbol}</td>
                              <td style={{ padding: 8, textAlign: 'right' }}>{o.quantity}</td>
                              <td style={{ padding: 8, textAlign: 'right' }}>₹{(o.fillPrice ?? o.requestedPrice).toFixed(2)}</td>
                              <td style={{ padding: 8, textAlign: 'right', color: 'var(--text-secondary)' }}>{o.exitReason ?? 'EXIT'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </Card>
                );
              })()}
              <Card title={`What the Radar Sees (${preset} · Score >= ${cfg.minScore})`} subtitle={`${qualified.length} setups passed all rejection gates · Click any row for Analysis`}>
                <div style={{ display: 'grid', gap: 10 }} className="tabular-nums">
                  {qualified.slice(0, 12).map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setSelectedSetup(s)}
                      style={{
                        textAlign: 'left',
                        padding: 12,
                        borderRadius: 8,
                        backgroundColor: 'var(--bg-elevated)',
                        border: '1px solid var(--border-subtle)',
                        color: 'var(--text-primary)',
                        display: 'flex',
                        justifyContent: 'space-between',
                        flexWrap: 'wrap',
                        gap: 8,
                        fontSize: '0.8125rem',
                      }}
                    >
                      <div>
                        <span style={{ fontWeight: 500 }}>{s.symbol}</span> ·{' '}
                        <span style={{ color: s.direction === 'BUY' ? 'var(--bullish)' : 'var(--bearish)' }}>{s.direction}</span> ·{' '}
                        <span style={{ color: 'var(--text-secondary)' }}>{s.strategyType}</span>
                      </div>
                      <div>
                        Tier {s.score >= 82 ? 'A' : 'B'} · Analysis ({s.score}/100) · R:R {s.riskReward}:1
                      </div>
                    </button>
                  ))}
                </div>
              </Card>
              </div>

              <Card title="Risk limits today" subtitle={`AI Radar · ${accountName}`}>
                <div style={{ display: 'grid', gap: 8, fontSize: '0.8125rem' }} className="tabular-nums">
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: 'var(--text-secondary)' }}>Trades today</span>
                    <span style={{ fontWeight: 500 }}>{orders.filter((o) => o.createdAt.startsWith(new Date().toISOString().slice(0, 10))).length} / 5</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: 'var(--text-secondary)' }}>Preset</span>
                    <span style={{ fontWeight: 500 }}>{preset}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: 'var(--text-secondary)' }}>Min Win Odds</span>
                    <span>{cfg.minOdds}%</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: 'var(--text-secondary)' }}>SL Cap / Risk</span>
                    <span>{cfg.slPct}% · {cfg.riskPct}%</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: 'var(--text-secondary)' }}>Qualified Now</span>
                    <span style={{ color: 'var(--bullish)' }}>{qualified.length} setups</span>
                  </div>
                </div>
              </Card>
              </div>
            </>
          )}

          {tab === 'MONITOR' && monitor && (
            <>
              <Card title="Rejection Gate Breakdown" subtitle="Why AI-Radar blocked low-probability or exhausted signals">
                {monitor.gateBreakdown.length === 0 ? (
                  <div style={{ color: 'var(--text-muted)', fontSize: '0.8125rem' }}>Run a Radar Scan to populate rejection gate telemetry.</div>
                ) : (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10 }} className="tabular-nums">
                    {monitor.gateBreakdown.map((g) => (
                      <div key={g.gate} style={{ padding: 12, borderRadius: 8, backgroundColor: 'var(--bg-elevated)', border: '1px solid var(--border-subtle)', fontSize: '0.8125rem' }}>
                        <div style={{ fontWeight: 500 }}>{g.gate}</div>
                        <div style={{ color: 'var(--bearish)', fontSize: '1.125rem', fontWeight: 500, marginTop: 4 }}>{g.count}</div>
                      </div>
                    ))}
                  </div>
                )}
              </Card>

              <Card title="Recent Radar Audit Log & Check Stock" subtitle={`${monitor.recentAudit.length} recent decisions`}>
                <div style={{ marginBottom: 10 }}>
                  <input
                    type="text"
                    placeholder="Check stock (filter by symbol, e.g. RELIANCE)"
                    value={checkSymbol}
                    onChange={(e) => setCheckSymbol(e.target.value)}
                    style={{ height: 34, width: 260, padding: '0 10px', borderRadius: 8, backgroundColor: 'var(--bg-elevated)', color: 'var(--text-primary)', border: '1px solid var(--border-subtle)', fontSize: '0.8125rem' }}
                  />
                </div>
                <div style={{ display: 'grid', gap: 6 }} className="tabular-nums">
                  {monitor.recentAudit
                    .filter((r) => !checkSymbol.trim() || r.symbol.toUpperCase().includes(checkSymbol.trim().toUpperCase()))
                    .slice(0, 25)
                    .map((r, i) => (
                    <div key={`${r.symbol}-${i}`} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: 8, borderRadius: 6, backgroundColor: 'var(--bg-elevated)', fontSize: '0.8125rem' }}>
                      <span>
                        <strong style={{ fontWeight: 500 }}>{r.symbol}</strong> ·{' '}
                        <span style={{ color: r.action === 'REJECTED' ? 'var(--bearish)' : 'var(--bullish)' }}>{r.action}</span>
                      </span>
                      <span style={{ color: 'var(--text-secondary)' }}>{r.reason}</span>
                    </div>
                  ))}
                </div>
              </Card>
            </>
          )}

          {tab === 'COMPARISON' && (() => {
            const buckets = [
              { label: 'AI Engine (Radar / ZTH / ComeBack)', match: (o: PaperOrderDto) => Boolean(o.why) },
              { label: 'Bracket / Tip Orders (Trailing SL)', match: (o: PaperOrderDto) => !o.why && Boolean(o.trailingSl) },
              { label: 'Manual Trades (Chart / Markets / Desk)', match: (o: PaperOrderDto) => !o.why && !o.trailingSl },
            ].map((b) => {
              const rows = orders.filter(b.match);
              const executed = rows.filter((o) => o.status === 'FILLED');
              const notional = executed.reduce((acc, o) => acc + (o.fillPrice ?? o.requestedPrice) * o.quantity, 0);
              return { ...b, total: rows.length, executed: executed.length, notional };
            });
            return (
              <Card title="AI vs Telegram vs Manual Comparison" subtitle="Execution breakdown across your active Paper Trading account">
                <div style={{ overflowX: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8125rem' }} className="tabular-nums">
                    <thead>
                      <tr style={{ borderBottom: '1px solid var(--border-subtle)', color: 'var(--text-secondary)' }}>
                        <th style={{ padding: 8, textAlign: 'left', fontWeight: 500 }}>SOURCE</th>
                        <th style={{ padding: 8, textAlign: 'right', fontWeight: 500 }}>ORDERS</th>
                        <th style={{ padding: 8, textAlign: 'right', fontWeight: 500 }}>EXECUTED</th>
                        <th style={{ padding: 8, textAlign: 'right', fontWeight: 500 }}>NOTIONAL VOLUME</th>
                      </tr>
                    </thead>
                    <tbody>
                      {buckets.map((b) => (
                        <tr key={b.label} style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                          <td style={{ padding: 8, fontWeight: 500 }}>{b.label}</td>
                          <td style={{ padding: 8, textAlign: 'right' }}>{b.total}</td>
                          <td style={{ padding: 8, textAlign: 'right', color: 'var(--bullish)' }}>{b.executed}</td>
                          <td style={{ padding: 8, textAlign: 'right' }}>₹{b.notional.toLocaleString('en-IN', { maximumFractionDigits: 0 })}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>
            );
          })()}

          {tab === 'SETTINGS' && (
            <Card title="Risk Guardrail Presets" subtitle="Controls minimum score, win odds & SL cap on AI Desk">
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
                {(Object.keys(PRESETS) as RiskPreset[]).map((k) => {
                  const p = PRESETS[k];
                  const active = preset === k;
                  return (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setPreset(k)}
                      style={{
                        textAlign: 'left',
                        padding: 16,
                        borderRadius: 10,
                        border: `1px solid ${active ? 'var(--border-strong)' : 'var(--border-subtle)'}`,
                        backgroundColor: active ? 'var(--bg-elevated)' : 'var(--bg-surface)',
                        color: 'var(--text-primary)',
                        display: 'grid',
                        gap: 4,
                      }}
                    >
                      <span style={{ fontWeight: 500 }}>{k}</span>
                      <span style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)' }}>
                        {p.minOdds}% Min Odds · {p.slPct}% SL · {p.riskPct}% Risk · Score {p.minScore}+
                      </span>
                    </button>
                  );
                })}
              </div>
            </Card>
          )}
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
