'use client';

import { useEffect, useState } from 'react';
import { Card, LoadingState } from '../../components/ui/Primitives';
import { apiClient } from '../../lib/api';

export default function ReportsPage() {
  const [tab, setTab] = useState<'DAILY' | 'WEEKLY'>('DAILY');
  const [data, setData] = useState<Awaited<ReturnType<typeof apiClient.getRejectionBacktrack>>['data'] | null>(null);
  const [loading, setLoading] = useState(true);

  async function load() {
    setLoading(true);
    try {
      const res = await apiClient.getRejectionBacktrack();
      setData(res.data);
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  function onDownloadMarkdown() {
    if (!data) return;
    const lines = [
      `# AI Reports — Rejection Backtracking (${tab})`,
      `- Filter Accuracy: ${data.filterAccuracyPercent}% (${data.savedCount} saved · ${data.missedCount} missed)`,
      `- Saved Loss: +${data.savedR}R | Missed Winners: ${data.missedR}R | Verdict: ${data.verdict}`,
      '',
      '## Gate-by-Gate Audit',
      ...data.byGate.map((g) => `- ${g.gate}: ${g.total} evaluated, ${g.saved} saved, ${g.missed} missed (${g.accuracyPercent}% acc, ${g.netR}R)`),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ai-rejection-report-${tab.toLowerCase()}.md`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div style={{ display: 'grid', gap: 20 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: '1.75rem', fontWeight: 500 }}>AI Reports — Rejection Backtracking</h1>
          <div style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)', marginTop: 4 }}>
            Post-market backtracking across AI - Radar, AI - ZTH &amp; ComeBack (MANUAL &amp; TELEGRAM excluded)
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button
            type="button"
            onClick={onDownloadMarkdown}
            disabled={!data}
            style={{
              height: 36,
              padding: '0 14px',
              borderRadius: 8,
              border: '1px solid var(--border-subtle)',
              backgroundColor: 'var(--bg-elevated)',
              color: 'var(--text-primary)',
              fontSize: '0.8125rem',
            }}
          >
            View Markdown
          </button>
          <button
            type="button"
            onClick={() => void load()}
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
            Run Backtrack Now
          </button>
        </div>
      </div>

      <div style={{ display: 'flex', gap: 8 }}>
        {(['DAILY', 'WEEKLY'] as const).map((t) => (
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
            {t === 'DAILY' ? 'Daily Report' : 'Weekly Combined'}
          </button>
        ))}
      </div>

      {loading ? (
        <LoadingState label="Running rejection backtrack" />
      ) : data ? (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12 }} className="tabular-nums">
            <div style={{ padding: 16, borderRadius: 12, backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>Filter Accuracy</div>
              <div style={{ fontSize: '1.375rem', fontWeight: 500, marginTop: 4 }}>{data.filterAccuracyPercent}%</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{data.savedCount} saved · {data.missedCount} missed</div>
            </div>
            <div style={{ padding: 16, borderRadius: 12, backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>Saved Loss (R)</div>
              <div style={{ fontSize: '1.375rem', fontWeight: 500, color: 'var(--bullish)', marginTop: 4 }}>+{data.savedR}R</div>
            </div>
            <div style={{ padding: 16, borderRadius: 12, backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>Missed Winners (R)</div>
              <div style={{ fontSize: '1.375rem', fontWeight: 500, color: 'var(--warning)', marginTop: 4 }}>{data.missedR}R</div>
            </div>
            <div style={{ padding: 16, borderRadius: 12, backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>Verdict</div>
              <div style={{ fontSize: '1.375rem', fontWeight: 500, marginTop: 4, color: data.verdict === 'NET_SAVED' ? 'var(--bullish)' : 'var(--warning)' }}>
                {data.verdict}
              </div>
            </div>
          </div>

          <Card title={tab === 'WEEKLY' ? 'Weekly Combined Gate Audit (7-Day Rolling)' : 'Gate-by-Gate Audit'} subtitle={`${data.totalEvaluated} rejected signals evaluated`}>
            {tab === 'WEEKLY' && (
              <div style={{ padding: 12, marginBottom: 12, borderRadius: 8, backgroundColor: 'var(--bg-elevated)', border: '1px solid var(--border-subtle)', display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12, fontSize: '0.8125rem' }} className="tabular-nums">
                <span>Rolling Net Edge: <strong style={{ color: data.savedR >= data.missedR ? 'var(--bullish)' : 'var(--warning)' }}>{(data.savedR - data.missedR).toFixed(2)}R</strong></span>
                <span>Gates Active: <strong>{data.byGate.length}</strong></span>
                <span>Filter Verdict: <strong>{data.verdict}</strong></span>
              </div>
            )}
            {data.byGate.length === 0 ? (
              <div style={{ color: 'var(--text-muted)', fontSize: '0.8125rem' }}>No rejected signals logged yet — run a Radar Scan first.</div>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8125rem' }} className="tabular-nums">
                  <thead>
                    <tr style={{ borderBottom: '1px solid var(--border-subtle)', color: 'var(--text-secondary)' }}>
                      <th style={{ padding: 8, textAlign: 'left', fontWeight: 500 }}>GATE</th>
                      <th style={{ padding: 8, textAlign: 'right', fontWeight: 500 }}>EVALUATED</th>
                      <th style={{ padding: 8, textAlign: 'right', fontWeight: 500 }}>SAVED</th>
                      <th style={{ padding: 8, textAlign: 'right', fontWeight: 500 }}>MISSED</th>
                      <th style={{ padding: 8, textAlign: 'right', fontWeight: 500 }}>ACCURACY</th>
                      <th style={{ padding: 8, textAlign: 'right', fontWeight: 500 }}>NET R</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.byGate.map((g) => (
                      <tr key={g.gate} style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                        <td style={{ padding: 8, fontWeight: 500 }}>{g.gate}</td>
                        <td style={{ padding: 8, textAlign: 'right' }}>{g.total}</td>
                        <td style={{ padding: 8, textAlign: 'right', color: 'var(--bullish)' }}>{g.saved}</td>
                        <td style={{ padding: 8, textAlign: 'right', color: 'var(--warning)' }}>{g.missed}</td>
                        <td style={{ padding: 8, textAlign: 'right' }}>{g.accuracyPercent}%</td>
                        <td style={{ padding: 8, textAlign: 'right' }}>{g.netR}R</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      ) : null}
    </div>
  );
}
