'use client';

import { useRef, useEffect, useState } from 'react';
import {
  BrokerCapabilityDto,
  BrokerConnectionDto,
  OrderPreviewResponse,
  SetupDirection,
  TaxPnlReportDto,
  UpstoxStatusDto,
} from '@atp/types';
import { colors } from '@atp/ui-tokens';
import { Card, ErrorState } from '../../components/ui/Primitives';
import { apiClient } from '../../lib/api';

const upstoxButton = { padding: '7px 12px', borderRadius: 6, border: 'none', backgroundColor: colors.brandPrimary, color: '#fff', fontWeight: 600 } as const;

/** Log in to Upstox for live option prices. Upstox sends the owner back here with a one-time code. */
function UpstoxCard() {
  const [status, setStatus] = useState<UpstoxStatusDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);

  useEffect(() => {
    // React runs effects twice in development; a second status call could overwrite the login's result.
    if (started.current) return;
    started.current = true;
    const query = new URLSearchParams(window.location.search);
    const code = query.get('code');
    const state = query.get('state');
    // The code works once, so it is taken out of the address bar before anything else.
    if (code) window.history.replaceState(null, '', window.location.pathname);
    (code && state ? apiClient.connectUpstox(code, state) : apiClient.getUpstoxStatus())
      .then((res) => setStatus(res.data))
      .catch((err) => {
        setError((err as Error).message);
        void apiClient.getUpstoxStatus().then((res) => setStatus(res.data)).catch(() => undefined);
      });
  }, []);

  const run = (action: () => Promise<void>) => {
    setError(null);
    void action().catch((err) => setError((err as Error).message));
  };

  return (
    <Card title="Upstox market data" subtitle="Live NIFTY and BANKNIFTY option prices. This app reads prices only and sends no order to Upstox.">
      {error && <ErrorState message={error} />}
      {status && (
        <div style={{ display: 'grid', gap: 10, justifyItems: 'start', fontSize: '0.84rem' }}>
          {!status.configured && (
            <div style={{ color: colors.textSecondary }}>
              Not set up. Add UPSTOX_API_KEY, UPSTOX_API_SECRET, UPSTOX_REDIRECT_URI, UPSTOX_OWNER_EMAIL and MFA_ENCRYPTION_KEY to the server&apos;s .env file, then restart it.
            </div>
          )}
          {status.configured && !status.allowed && <div style={{ color: colors.textSecondary }}>Only the owner named on the server can connect Upstox.</div>}
          {status.configured && status.allowed && (
            <>
              <div style={{ color: status.connected ? colors.bullish : colors.textSecondary }}>
                {status.connected && status.expiresAt
                  ? `Connected until ${new Date(status.expiresAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })} IST`
                  : 'Not connected. Upstox asks for a new login each trading day.'}
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" style={upstoxButton} onClick={() => run(async () => { window.location.assign((await apiClient.getUpstoxLoginUrl()).data.url); })}>
                  Log in to Upstox
                </button>
                {status.connected && (
                  <button type="button" style={{ ...upstoxButton, backgroundColor: colors.bearish }} onClick={() => run(async () => setStatus((await apiClient.disconnectUpstox()).data))}>
                    Disconnect
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </Card>
  );
}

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
      <UpstoxCard />
      <Card
        title="Brokers"
        subtitle="Apart from Upstox market data above, broker login is not built: recording consent links no account and reads no holdings. No order is sent to any broker."
      >
        {error && <ErrorState message={error} />}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
          {brokers.map((b) => (
            <div key={b.code} style={{ padding: 14, borderRadius: 10, backgroundColor: colors.bgElevated, border: `1px solid ${colors.borderSubtle}`, display: 'grid', gap: 8 }}>
              <strong>{b.name}</strong>
              <div style={{ fontSize: '0.78rem', color: colors.textSecondary }}>
                Not connected
              </div>
              <button
                onClick={() => onConnect(b.code)}
                style={{ padding: '7px 12px', borderRadius: 6, border: 'none', backgroundColor: colors.brandPrimary, color: '#fff', fontWeight: 600 }}
              >
                Record my consent
              </button>
            </div>
          ))}
        </div>
      </Card>

      {connections.length > 0 && (
        <Card title="Consent records" subtitle="No broker account is linked to these">
          {connections.map((c) => (
            <div key={c.id} style={{ padding: 10, borderBottom: `1px solid ${colors.borderSubtle}`, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <span>
                <strong>{c.broker}</strong> • consent recorded for {c.scopes.join(', ')}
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
