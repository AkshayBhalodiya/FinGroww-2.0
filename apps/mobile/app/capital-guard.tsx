import { useState } from 'react';
import { InstrumentType, PositionSizeResponse } from '@atp/types';
import { colors } from '@atp/ui-tokens';
import { mobileApiClient } from '../src/lib/secure-api';
import { MobileErrorBanner } from '../src/components/MobilePrimitives';
import { Button, Card, Choices, Field, Metrics, Notice, Row2, Screen, SignInGate, inr, useAction, useSession } from '../src/components/ui';

export default function CapitalGuardScreen() {
  const signedIn = useSession();
  const { busy, error, run } = useAction();
  const [capital, setCapital] = useState('100000');
  const [risk, setRisk] = useState('1');
  const [entry, setEntry] = useState('250');
  const [stop, setStop] = useState('245');
  const [type, setType] = useState<InstrumentType>(InstrumentType.EQUITY);
  const [lot, setLot] = useState('1');
  const [result, setResult] = useState<PositionSizeResponse | null>(null);

  function calculate() {
    setResult(null);
    void run(async () => {
      setResult(
        (await mobileApiClient.calculatePositionSize({
          capital: Number(capital),
          riskPercent: Number(risk),
          entryPrice: Number(entry),
          stopPrice: Number(stop),
          instrumentType: type,
          lotSize: Number(lot) || 1,
        })).data,
      );
    });
  }

  return (
    <Screen>
      <SignInGate signedIn={signedIn} what="the position calculator">
        <Card title="Position size & risk" subtitle="Deterministic sizing before you apply a setup.">
          <Row2>
            <Field label="Capital ₹" value={capital} onChangeText={setCapital} keyboardType="decimal-pad" />
            <Field label="Risk per trade %" value={risk} onChangeText={setRisk} keyboardType="decimal-pad" />
          </Row2>
          <Row2>
            <Field label="Entry price" value={entry} onChangeText={setEntry} keyboardType="decimal-pad" />
            <Field label="Stop loss" value={stop} onChangeText={setStop} keyboardType="decimal-pad" />
          </Row2>
          <Choices<InstrumentType>
            label="Instrument"
            value={type}
            onChange={setType}
            options={[
              { value: InstrumentType.EQUITY, label: 'Equity' },
              { value: InstrumentType.OPTIDX, label: 'Index option' },
              { value: InstrumentType.OPTSTK, label: 'Stock option' },
            ]}
          />
          {type !== InstrumentType.EQUITY && <Field label="Lot size" value={lot} onChangeText={setLot} keyboardType="number-pad" />}
          <Button label="Calculate position size" disabled={busy} onPress={calculate} />
        </Card>
        {error && <MobileErrorBanner message={error} />}
        {result && (
          <Card title="Result">
            <Metrics
              items={[
                { label: 'Quantity', value: String(result.quantity), color: colors.bullish },
                { label: 'Max risk', value: inr(result.riskAmount) },
                { label: 'Risk per unit', value: inr(result.riskPerUnit) },
                { label: 'Exposure', value: inr(result.estimatedExposure) },
              ]}
            />
            {result.warnings.map((w) => <Notice key={w} tone="warning">{w}</Notice>)}
          </Card>
        )}
      </SignInGate>
    </Screen>
  );
}
