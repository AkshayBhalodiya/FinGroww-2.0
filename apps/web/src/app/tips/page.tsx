'use client';

import { useMemo, useState } from 'react';
import { OptionType, SetupDirection } from '@atp/types';
import { Card } from '../../components/ui/Primitives';
import { apiClient } from '../../lib/api';

interface ParsedTip {
  side: SetupDirection;
  symbol: string;
  strike?: number;
  optionType?: OptionType;
  entry?: number;
  stopLoss?: number;
  targets: number[];
}

function parseTipText(raw: string): ParsedTip | null {
  const clean = raw.toUpperCase().replace(/₹|,/g, ' ').replace(/\s+/g, ' ').trim();
  if (!clean) return null;
  const side = /\bSELL\b/.test(clean) ? SetupDirection.SELL : SetupDirection.BUY;
  const optMatch = /\b([A-Z]{2,15})\s+(\d{2,6})\s+(CE|PE)\b/.exec(clean);
  const symMatch = /\b(?:BUY|SELL)\s+([A-Z]{2,15})\b/.exec(clean);
  const symbol = optMatch?.[1] ?? symMatch?.[1] ?? '';
  if (!symbol) return null;

  const entryMatch = /(?:@|AT|ABOVE|AROUND|ENTRY)\s*(\d+(?:\.\d+)?)/.exec(clean);
  const slMatch = /(?:SL|STOP\s*LOSS)\s*[:=-]?\s*(\d+(?:\.\d+)?)/.exec(clean);
  const tMatches = [...clean.matchAll(/(?:T\d*|TARGET\d*|TGT\d*)\s*[:=-]?\s*(\d+(?:\.\d+)?)/g)].map((m) => Number(m[1]));

  return {
    side,
    symbol,
    strike: optMatch ? Number(optMatch[2]) : undefined,
    optionType: optMatch ? (optMatch[3] as OptionType) : undefined,
    entry: entryMatch ? Number(entryMatch[1]) : undefined,
    stopLoss: slMatch ? Number(slMatch[1]) : undefined,
    targets: tMatches.filter((n) => Number.isFinite(n) && n > 0),
  };
}

export default function TipsPage() {
  const [rawTip, setRawTip] = useState('BUY NIFTY 25100 CE @ 145 SL 110 T1 190 T2 230');
  const [autoExecute, setAutoExecute] = useState(false);
  const [amountPerTrade, setAmountPerTrade] = useState(25000);
  const [trailingMode, setTrailingMode] = useState<'OFF' | 'STEP_UP' | 'TO_COST_T1'>('TO_COST_T1');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [placing, setPlacing] = useState(false);

  const parsed = useMemo(() => parseTipText(rawTip), [rawTip]);

  async function onPlaceParsedTip() {
    if (!parsed) return;
    setPlacing(true);
    setStatusMsg(null);
    try {
      const accRes = await apiClient.listPaperAccounts();
      let acc = accRes.data[0];
      if (!acc) acc = (await apiClient.createPaperAccount('Virtual Desk', 100000)).data;

      let orderSymbol = parsed.symbol;
      let lotSize = 1;
      let price = parsed.entry ?? 100;

      if (parsed.strike && parsed.optionType) {
        const oq = await apiClient.getOptionQuote(parsed.symbol, parsed.strike, parsed.optionType).then((r) => r.data).catch(() => null);
        const expiryIso = oq?.expiry ?? new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10);
        orderSymbol = `${parsed.symbol}-${expiryIso.replace(/-/g, '')}-${parsed.strike}-${parsed.optionType}`;
        lotSize = oq?.lotSize ?? (parsed.symbol === 'NIFTY' ? 65 : parsed.symbol === 'BANKNIFTY' ? 30 : 1);
        if (oq && oq.ltp > 0) price = oq.ltp;
      }

      const lots = Math.max(1, Math.floor(amountPerTrade / Math.max(1, price * lotSize)));
      const qty = lots * lotSize;
      const res = await apiClient.submitPaperOrder({
        accountId: acc.id,
        symbol: orderSymbol,
        side: parsed.side,
        orderType: 'MARKET',
        quantity: qty,
        requestedPrice: price,
        stopLoss: parsed.stopLoss,
        targetPrice: parsed.targets[0],
        trailingSl: trailingMode !== 'OFF',
        clientOrderId: `tip-${orderSymbol}-${Date.now()}`,
      });
      setStatusMsg(`Tip order ${res.data.status}: ${parsed.side} ${orderSymbol} x${qty} @ ₹${res.data.fillPrice ?? price}`);
    } catch (err) {
      setStatusMsg(`Error: ${(err as Error).message}`);
    } finally {
      setPlacing(false);
    }
  }

  return (
    <div style={{ display: 'grid', gap: 20 }}>
      <div>
        <h1 style={{ margin: 0, fontSize: '1.75rem', fontWeight: 500 }}>Trading Tips &amp; Follow Settings</h1>
        <div style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)', marginTop: 4 }}>
          Paste any Telegram/WhatsApp tip to parse symbol, strike, SL, targets and execute in Paper Trading
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 16 }}>
        <Card title="Paste a Tip" subtitle="Auto-extracts BUY/SELL, strike, entry, SL & targets">
          <div style={{ display: 'grid', gap: 12 }}>
            <textarea
              rows={4}
              value={rawTip}
              onChange={(e) => setRawTip(e.target.value)}
              placeholder="e.g. BUY NIFTY 25100 CE @ 145 SL 110 T1 190 T2 230"
              style={{
                width: '100%',
                padding: 12,
                borderRadius: 8,
                backgroundColor: 'var(--bg-elevated)',
                color: 'var(--text-primary)',
                border: '1px solid var(--border-subtle)',
                fontSize: '0.875rem',
              }}
            />

            {parsed ? (
              <div style={{ padding: 12, borderRadius: 8, backgroundColor: 'var(--bg-elevated)', border: '1px solid var(--border-subtle)', display: 'grid', gap: 6, fontSize: '0.8125rem' }} className="tabular-nums">
                <div style={{ fontWeight: 500 }}>
                  Parsed: {parsed.side} {parsed.symbol} {parsed.strike ? `${parsed.strike} ${parsed.optionType}` : '(Spot)'}
                </div>
                <div style={{ color: 'var(--text-secondary)' }}>
                  Entry: {parsed.entry ?? 'Market'} · SL: {parsed.stopLoss ?? '—'} · Targets: {parsed.targets.join(' / ') || '—'}
                </div>
              </div>
            ) : (
              <div style={{ color: 'var(--text-muted)', fontSize: '0.8125rem' }}>Enter a tip above to parse</div>
            )}

            {statusMsg && <div style={{ fontSize: '0.8125rem', color: 'var(--bullish)' }}>{statusMsg}</div>}

            <button
              type="button"
              disabled={!parsed || placing}
              onClick={() => void onPlaceParsedTip()}
              style={{
                height: 36,
                padding: '0 16px',
                borderRadius: 8,
                border: 'none',
                backgroundColor: '#ededed',
                color: '#141415',
                fontWeight: 500,
                fontSize: '0.875rem',
                justifySelf: 'start',
              }}
            >
              {placing ? 'Placing...' : 'Place Paper Order'}
            </button>
          </div>
        </Card>

        <Card title="Follow Settings" subtitle="Automation & risk controls for incoming tips">
          <div style={{ display: 'grid', gap: 12, fontSize: '0.8125rem' }}>
            <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span>Execution mode</span>
              <select
                value={autoExecute ? 'AUTO' : 'ASK'}
                onChange={(e) => setAutoExecute(e.target.value === 'AUTO')}
                style={{ height: 32, padding: '0 10px', borderRadius: 8, backgroundColor: 'var(--bg-elevated)', color: 'var(--text-primary)', border: '1px solid var(--border-subtle)' }}
              >
                <option value="ASK">Ask me first</option>
                <option value="AUTO">Trade automatically</option>
              </select>
            </label>
            <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span>Amount per trade (₹)</span>
              <input
                type="number"
                min={5000}
                step={5000}
                value={amountPerTrade}
                onChange={(e) => setAmountPerTrade(Math.max(5000, Number(e.target.value)))}
                style={{ height: 32, width: 120, padding: '0 10px', borderRadius: 8, backgroundColor: 'var(--bg-elevated)', color: 'var(--text-primary)', border: '1px solid var(--border-subtle)' }}
              />
            </label>
            <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span>Trailing stop-loss</span>
              <select
                value={trailingMode}
                onChange={(e) => setTrailingMode(e.target.value as 'OFF' | 'STEP_UP' | 'TO_COST_T1')}
                style={{ height: 32, padding: '0 10px', borderRadius: 8, backgroundColor: 'var(--bg-elevated)', color: 'var(--text-primary)', border: '1px solid var(--border-subtle)' }}
              >
                <option value="TO_COST_T1">To cost at T1</option>
                <option value="STEP_UP">Step up at each target</option>
                <option value="OFF">Off</option>
              </select>
            </label>
          </div>
        </Card>
      </div>
    </div>
  );
}
