'use client';

import { useEffect, useState } from 'react';
import { LogicalOperator, ScannerDefinitionDto, ScannerRunDto } from '@atp/types';
import { colors } from '@atp/ui-tokens';
import { Card, ErrorState, LoadingState } from '../../components/ui/Primitives';
import { SourceBadge } from '../../components/ui/SourceBadge';
import { apiClient } from '../../lib/api';

export default function ScannersPage() {
  const [scanners, setScanners] = useState<ScannerDefinitionDto[]>([]);
  const [name, setName] = useState('Momentum RSI > 55');
  const [minRsi, setMinRsi] = useState(55);
  const [runResult, setRunResult] = useState<ScannerRunDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  function load() {
    setLoading(true);
    apiClient
      .listScanners()
      .then((res) => setScanners(res.data))
      .catch((err) => setError((err as Error).message))
      .finally(() => setLoading(false));
  }

  useEffect(() => {
    load();
  }, []);

  async function onCreate(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await apiClient.createScanner({
        name,
        operator: LogicalOperator.AND,
        conditions: [{ field: 'rsi14', op: 'GTE', value: minRsi }],
      });
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function onRun(id: string) {
    setError(null);
    try {
      const res = await apiClient.runScanner(id);
      setRunResult(res.data);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <div style={{ display: 'grid', gap: 20 }}>
      <Card title="Market Scanners" subtitle="Custom AND/OR rule builder and repeatable snapshot runs">
        <div style={{ padding: 12, borderRadius: 10, backgroundColor: 'rgba(251, 191, 36, 0.12)', border: `1px solid ${colors.warning}`, color: colors.textSecondary, marginBottom: 14 }}>
          Runs currently evaluate a curated MVP snapshot, not a live exchange universe. Source and freshness are shown in each result.
        </div>
        {error && <ErrorState message={error} />}
        <form onSubmit={onCreate} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 16 }}>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Scanner Name" style={{ padding: 8, borderRadius: 6, backgroundColor: colors.bgElevated, color: colors.textPrimary, border: `1px solid ${colors.borderSubtle}` }} />
          <input type="number" value={minRsi} onChange={(e) => setMinRsi(Number(e.target.value))} placeholder="Min RSI(14)" style={{ padding: 8, borderRadius: 6, backgroundColor: colors.bgElevated, color: colors.textPrimary, border: `1px solid ${colors.borderSubtle}` }} />
          <button type="submit" style={{ padding: '8px 14px', borderRadius: 6, border: 'none', backgroundColor: colors.brandPrimary, color: '#fff', fontWeight: 600 }}>
            Save Scanner
          </button>
        </form>
        {loading && <LoadingState label="Loading scanners..." />}
        {scanners.map((s) => (
          <div key={s.id} style={{ padding: 10, borderBottom: `1px solid ${colors.borderSubtle}`, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span><strong>{s.name}</strong> (v{s.version} • {s.operator})</span>
            <button onClick={() => onRun(s.id)} style={{ padding: '6px 12px', borderRadius: 6, border: 'none', backgroundColor: colors.bullish, color: '#fff', cursor: 'pointer' }}>
              Run Scan
            </button>
          </div>
        ))}
      </Card>

      {runResult && (
        <Card title="Scanner Results">
          <div style={{ marginBottom: 12 }}>
            <SourceBadge source={runResult.source} freshness={runResult.freshness} label={runResult.label} />
          </div>
          {runResult.results.map((r) => (
            <div key={r.symbol} style={{ padding: 8, borderBottom: `1px solid ${colors.borderSubtle}`, display: 'flex', justifyContent: 'space-between' }}>
              <strong>{r.symbol}</strong>
              <span>Price: ₹{r.lastPrice} | Chg: {r.changePercent}% | RSI(14): {r.rsi14} | VolRatio: {r.volumeRatio}x</span>
            </div>
          ))}
        </Card>
      )}
    </div>
  );
}
