import { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { BrokerCapabilityDto, BrokerConnectionDto, OrderPreviewResponse, SetupDirection, TaxPnlReportDto } from '@atp/types';
import { colors } from '@atp/ui-tokens';
import { mobileApiClient } from '../src/lib/secure-api';
import { MobileErrorBanner } from '../src/components/MobilePrimitives';
import { Button, Card, Choices, Field, ListRow, Metrics, Muted, Notice, Row2, Screen, Sheet, SignInGate, inr, pnlColor, useAction, useSession } from '../src/components/ui';

export default function BrokersScreen() {
  const signedIn = useSession();
  const { busy, error, run, setError } = useAction();
  const [brokers, setBrokers] = useState<BrokerCapabilityDto[]>([]);
  const [connections, setConnections] = useState<BrokerConnectionDto[]>([]);
  const [tax, setTax] = useState<TaxPnlReportDto | null>(null);
  const [preview, setPreview] = useState<OrderPreviewResponse | null>(null);
  const [apiKey, setApiKey] = useState<string | null>(null);
  const [consentFor, setConsentFor] = useState<BrokerCapabilityDto | null>(null);
  const [previewFor, setPreviewFor] = useState<string | null>(null);
  const [symbol, setSymbol] = useState('RELIANCE');
  const [quantity, setQuantity] = useState('1');
  const [side, setSide] = useState<SetupDirection>(SetupDirection.BUY);

  const load = useCallback(async () => {
    await Promise.all([
      mobileApiClient.listBrokers().then((r) => setBrokers(r.data)).catch(() => undefined),
      mobileApiClient.listBrokerConnections().then((r) => setConnections(r.data)).catch((err) => setError((err as Error).message)),
      mobileApiClient.getTaxPnlReport().then((r) => setTax(r.data)).catch(() => undefined),
    ]);
  }, [setError]);

  useFocusEffect(
    useCallback(() => {
      if (signedIn) void load();
    }, [signedIn, load]),
  );

  return (
    <Screen onRefresh={signedIn ? load : undefined}>
      <SignInGate signedIn={signedIn} what="broker connections">
        <Notice tone="warning">Live broker execution is off until compliance and broker approvals. Previews never place an order.</Notice>
        {error && <MobileErrorBanner message={error} />}
        <Card title="Brokers">
          {brokers.map((b) => (
            <ListRow
              key={b.code}
              title={b.name}
              subtitle={`Holdings sync: ${b.supportsHoldingsSync ? 'yes' : 'no'} · Live execution: ${b.executionApproved ? 'approved' : 'gated'}`}
              right={<Button small variant="secondary" label="Connect" disabled={busy} onPress={() => setConsentFor(b)} />}
            />
          ))}
        </Card>
        {connections.length > 0 && (
          <Card title="Your connections">
            {connections.map((c) => (
              <ListRow
                key={c.id}
                title={`${c.broker} · ${c.status}`}
                subtitle={`Scopes: ${c.scopes.join(', ')}`}
                right={
                  c.status === 'CONNECTED' ? (
                    <Row2>
                      <Button small variant="secondary" label="Preview" onPress={() => setPreviewFor(c.id)} />
                      <Button small variant="sell" label="Revoke" disabled={busy} onPress={() => void run(async () => {
                        await mobileApiClient.disconnectBroker(c.id);
                        await load();
                      })} />
                    </Row2>
                  ) : undefined
                }
              />
            ))}
          </Card>
        )}
        {preview && (
          <Card title="Order preview (not submitted)">
            <Muted>{preview.side} {preview.quantity} {preview.symbol} ({preview.orderType}) · est. {inr(preview.estimatedValue)}</Muted>
            <Muted>Live execution enabled: {String(preview.brokerExecutionEnabled)}</Muted>
            {preview.warnings.map((w) => <Muted key={w} color={colors.warning}>{w}</Muted>)}
          </Card>
        )}
        {tax && (
          <Card title={`Tax & turnover (${tax.financialYear})`} subtitle={tax.assumptions.join(' ')}>
            <Metrics
              items={[
                { label: 'Realized equity P&L', value: inr(tax.realizedEquityPnl), color: pnlColor(tax.realizedEquityPnl) },
                { label: 'Charges recorded', value: inr(tax.totalChargesRecorded) },
              ]}
            />
          </Card>
        )}
        <Card title="Developer API keys" subtitle="Scoped keys, hashed at rest.">
          <Button
            small variant="secondary" label="Generate read-only key" disabled={busy}
            onPress={() => void run(async () => {
              setApiKey((await mobileApiClient.createApiKey('Portfolio Sync Script', ['read:market'])).data.key);
            })}
          />
          {apiKey && (
            <>
              <Muted>Shown once. Long-press to copy.</Muted>
              <Field value={apiKey} multiline selectTextOnFocus />
            </>
          )}
        </Card>
      </SignInGate>

      <Sheet visible={consentFor !== null} title={`Connect ${consentFor?.name ?? ''}?`} onClose={() => setConsentFor(null)}>
        <Muted>You allow the app to read your holdings and positions. It cannot place orders, and you can revoke access at any time.</Muted>
        <Button
          label="I consent, connect"
          onPress={() => {
            const broker = consentFor;
            setConsentFor(null);
            if (!broker) return;
            void run(async () => {
              await mobileApiClient.connectBroker(broker.code, true, ['READ_HOLDINGS', 'READ_POSITIONS']);
              await load();
            });
          }}
        />
        <Button variant="secondary" label="Cancel" onPress={() => setConsentFor(null)} />
      </Sheet>

      <Sheet visible={previewFor !== null} title="Preview an order" onClose={() => setPreviewFor(null)}>
        <Field label="Symbol" value={symbol} onChangeText={setSymbol} autoCapitalize="characters" />
        <Field label="Quantity" value={quantity} onChangeText={setQuantity} keyboardType="number-pad" />
        <Choices<SetupDirection> value={side} onChange={setSide} options={[{ value: SetupDirection.BUY, label: 'Buy' }, { value: SetupDirection.SELL, label: 'Sell' }]} />
        <Button
          label="Preview"
          disabled={!symbol.trim() || !(Number(quantity) >= 1)}
          onPress={() => {
            const connectionId = previewFor;
            setPreviewFor(null);
            if (!connectionId) return;
            setPreview(null);
            void run(async () => {
              setPreview((await mobileApiClient.previewBrokerOrder({ connectionId, symbol: symbol.trim().toUpperCase(), side, quantity: Number(quantity), orderType: 'MARKET' })).data);
            });
          }}
        />
      </Sheet>
    </Screen>
  );
}
