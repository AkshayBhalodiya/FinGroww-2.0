'use client';

import { useEffect, useState } from 'react';
import {
  BrokerCapabilityDto,
  BrokerConnectionDto,
  OrderPreviewResponse,
  SetupDirection,
  TaxPnlReportDto,
} from '@atp/types';
import { colors } from '@atp/ui-tokens';
import { Card, ErrorState } from '../../components/ui/Primitives';
import { apiClient } from '../../lib/api';

export default function BrokersPage() {
  const [brokers, setBrokers] = useState<BrokerCapabilityDto[]>([]);
  const [connections, setConnections] = useState<BrokerConnectionDto[]>([]);
  const [taxReport, setTaxReport] = useState<TaxPnlReportDto | null>(null);
  const [preview, setPreview] = useState<OrderPreviewResponse | null>(null);
  const [apiKeyResult, setApiKeyResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  function load() {
    apiClient
      .listBrokers()
      .then((res) => setBrokers(res.data))
      .catch(() => undefined);

    apiClient
      .listBrokerConnections()
      .then((res) => setConnections(res.data))
      .catch((err) => setError((err as Error).message));

    apiClient
      .getTaxPnlReport()
      .then((res) => setTaxReport(res.data))
      .catch(() => undefined);
  }

  useEffect(() => {
    load();
  }, []);

  async function onConnect(code: string) {
    setError(null);
    try {
      await apiClient.connectBroker(code, true, ['READ_HOLDINGS', 'READ_POSITIONS']);
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function onPreviewOrder(connectionId: string) {
    setError(null);
    try {
      const res = await apiClient.previewBrokerOrder({
        connectionId,
        symbol: 'RELIANCE',
        side: SetupDirection.BUY,
        quantity: 1,
        orderType: 'MARKET',
        price: 1300,
      });
      setPreview(res.data);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function onCreateKey() {
    setError(null);
    try {
      const res = await apiClient.createApiKey('Portfolio Sync Script', ['read:market']);
      setApiKeyResult(`Created key (shown once): ${res.data.key}`);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <div style={{ display: 'grid', gap: 20 }}>
      <Card
        title="Broker Ecosystem (Gated Phase 4)"
        subtitle="Live broker execution is disabled by default (BROKER_EXECUTION_ENABLED=false) until compliance & broker approvals."
      >
        {error && <ErrorState message={error} />}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
          {brokers.map((b) => (
            <div key={b.code} style={{ padding: 14, borderRadius: 10, backgroundColor: colors.bgElevated, border: `1px solid ${colors.borderSubtle}`, display: 'grid', gap: 8 }}>
              <strong>{b.name}</strong>
              <div style={{ fontSize: '0.78rem', color: colors.textSecondary }}>
                Holdings Sync: {b.supportsHoldingsSync ? 'Supported' : 'No'} • Live Execution: {b.executionApproved ? 'Approved' : 'Gated'}
              </div>
              <button
                onClick={() => onConnect(b.code)}
                style={{ padding: '7px 12px', borderRadius: 6, border: 'none', backgroundColor: colors.brandPrimary, color: '#fff', fontWeight: 600 }}
              >
                Connect with Consent
              </button>
            </div>
          ))}
        </div>
      </Card>

      {connections.length > 0 && (
        <Card title="Active Broker Connections">
          {connections.map((c) => (
            <div key={c.id} style={{ padding: 10, borderBottom: `1px solid ${colors.borderSubtle}`, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <span>
                <strong>{c.broker}</strong> • {c.status} • Scopes: {c.scopes.join(', ')}
              </span>
              <div style={{ display: 'flex', gap: 8 }}>
                <button onClick={() => onPreviewOrder(c.id)} style={{ padding: '6px 10px', borderRadius: 6, border: 'none', backgroundColor: colors.bullish, color: '#fff' }}>
                  Preview Order
                </button>
                <button onClick={() => apiClient.disconnectBroker(c.id).then(load)} style={{ padding: '6px 10px', borderRadius: 6, border: 'none', backgroundColor: colors.bearish, color: '#fff' }}>
                  Revoke
                </button>
              </div>
            </div>
          ))}
        </Card>
      )}

      {preview && (
        <Card title="Order Preview (Does Not Submit)">
          <div>Symbol: <strong>{preview.symbol}</strong> • {preview.side} {preview.quantity} ({preview.orderType})</div>
          <div>Live Execution Enabled: <strong style={{ color: colors.warning }}>{String(preview.brokerExecutionEnabled)}</strong></div>
          {preview.warnings.map((w, i) => (
            <div key={i} style={{ color: colors.warning, marginTop: 4 }}>{w}</div>
          ))}
        </Card>
      )}

      {taxReport && (
        <Card title={`Tax & Turnover Export (${taxReport.financialYear})`} subtitle={taxReport.assumptions.join(' ')}>
          <div>Realized Equity P&L: <strong>₹{taxReport.realizedEquityPnl}</strong></div>
          <div>Recorded Charges: <strong>₹{taxReport.totalChargesRecorded}</strong></div>
        </Card>
      )}

      <Card title="Developer API Keys" subtitle="Scoped keys hashed at rest">
        <button onClick={onCreateKey} style={{ padding: '8px 14px', borderRadius: 6, border: 'none', backgroundColor: colors.bgElevated, color: colors.textPrimary, borderStyle: 'solid', borderWidth: 1, borderColor: colors.borderSubtle }}>
          Generate Scoped API Key
        </button>
        {apiKeyResult && (
          <div style={{ marginTop: 10, padding: 10, borderRadius: 6, backgroundColor: colors.bgElevated, color: colors.bullish, fontSize: '0.84rem', wordBreak: 'break-all' }}>
            {apiKeyResult}
          </div>
        )}
      </Card>
    </div>
  );
}
