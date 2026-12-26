'use client';

import { useState } from 'react';
import { InstrumentType, PositionSizeResponse } from '@atp/types';
import { colors } from '@atp/ui-tokens';
import { Card, ErrorState } from '../../components/ui/Primitives';
import { apiClient } from '../../lib/api';

export default function CapitalGuardPage() {
  const [capital, setCapital] = useState(100000);
  const [riskPercent, setRiskPercent] = useState(1);
  const [entryPrice, setEntryPrice] = useState(250);
  const [stopPrice, setStopPrice] = useState(245);
  const [instrumentType, setInstrumentType] = useState<InstrumentType>(InstrumentType.EQUITY);
  const [lotSize, setLotSize] = useState(1);
  const [result, setResult] = useState<PositionSizeResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function onCalculate(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const res = await apiClient.calculatePositionSize({
        capital,
        riskPercent,
        entryPrice,
        stopPrice,
        instrumentType,
        lotSize,
      });
      setResult(res.data);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <Card
      title="CapitalGuard — Position Size & Risk Calculator"
      subtitle="Deterministic position sizing before you apply a setup"
    >
      {error && <ErrorState message={error} />}
      <form onSubmit={onCalculate} style={{ display: 'grid', gap: 12, maxWidth: 480 }}>
        <label style={{ display: 'grid', gap: 4, fontSize: '0.875rem' }}>
          <span>Capital (₹)</span>
          <input type="number" value={capital} onChange={(e) => setCapital(Number(e.target.value))} style={{ padding: 8, borderRadius: 6, backgroundColor: colors.bgElevated, color: colors.textPrimary, border: `1px solid ${colors.borderSubtle}` }} />
        </label>
        <label style={{ display: 'grid', gap: 4, fontSize: '0.875rem' }}>
          <span>Risk per trade (%)</span>
          <input type="number" step="0.1" value={riskPercent} onChange={(e) => setRiskPercent(Number(e.target.value))} style={{ padding: 8, borderRadius: 6, backgroundColor: colors.bgElevated, color: colors.textPrimary, border: `1px solid ${colors.borderSubtle}` }} />
        </label>
        <label style={{ display: 'grid', gap: 4, fontSize: '0.875rem' }}>
          <span>Entry Price</span>
          <input type="number" step="0.05" value={entryPrice} onChange={(e) => setEntryPrice(Number(e.target.value))} style={{ padding: 8, borderRadius: 6, backgroundColor: colors.bgElevated, color: colors.textPrimary, border: `1px solid ${colors.borderSubtle}` }} />
        </label>
        <label style={{ display: 'grid', gap: 4, fontSize: '0.875rem' }}>
          <span>Stop Loss Price</span>
          <input type="number" step="0.05" value={stopPrice} onChange={(e) => setStopPrice(Number(e.target.value))} style={{ padding: 8, borderRadius: 6, backgroundColor: colors.bgElevated, color: colors.textPrimary, border: `1px solid ${colors.borderSubtle}` }} />
        </label>
        <label style={{ display: 'grid', gap: 4, fontSize: '0.875rem' }}>
          <span>Instrument Type</span>
          <select value={instrumentType} onChange={(e) => setInstrumentType(e.target.value as InstrumentType)} style={{ padding: 8, borderRadius: 6, backgroundColor: colors.bgElevated, color: colors.textPrimary, border: `1px solid ${colors.borderSubtle}` }}>
            <option value={InstrumentType.EQUITY}>EQUITY</option>
            <option value={InstrumentType.OPTIDX}>OPTIDX (F&O Lot Rounding)</option>
            <option value={InstrumentType.OPTSTK}>OPTSTK (F&O Lot Rounding)</option>
          </select>
        </label>
        {instrumentType !== InstrumentType.EQUITY && (
          <label style={{ display: 'grid', gap: 4, fontSize: '0.875rem' }}>
            <span>Lot Size</span>
            <input type="number" min={1} value={lotSize} onChange={(e) => setLotSize(Number(e.target.value))} style={{ padding: 8, borderRadius: 6, backgroundColor: colors.bgElevated, color: colors.textPrimary, border: `1px solid ${colors.borderSubtle}` }} />
          </label>
        )}
        <button type="submit" style={{ padding: '10px 16px', borderRadius: 8, border: 'none', backgroundColor: colors.brandPrimary, color: '#fff', fontWeight: 600, cursor: 'pointer' }}>
          Calculate Position Size
        </button>
      </form>

      {result && (
        <div style={{ marginTop: 20, padding: 16, borderRadius: 10, backgroundColor: colors.bgElevated, border: `1px solid ${colors.borderSubtle}` }}>
          <div>Max Risk Amount: <strong>₹{result.riskAmount}</strong></div>
          <div>Risk per Unit: <strong>₹{result.riskPerUnit}</strong></div>
          <div>Recommended Quantity: <strong style={{ color: colors.bullish }}>{result.quantity}</strong></div>
          <div>Estimated Exposure: <strong>₹{result.estimatedExposure}</strong></div>
          {result.warnings.length > 0 && (
            <ul style={{ color: colors.warning, marginTop: 8 }}>
              {result.warnings.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Card>
  );
}
