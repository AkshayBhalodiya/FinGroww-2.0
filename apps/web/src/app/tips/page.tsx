'use client';

import { useEffect, useMemo, useState } from 'react';
import { OptionType, SetupDirection } from '@atp/types';
import { Card } from '../../components/ui/Primitives';
import { apiClient, submitOrderWithConfirm } from '../../lib/api';

interface TipFeedItem {
  id: string;
  channel: 'AI-ZTH' | 'COMEBACK' | 'PASTED';
  text: string;
  createdAt: string;
}

const DEFAULT_TIPS: TipFeedItem[] = [
  { id: 't1', channel: 'AI-ZTH', text: 'BUY NIFTY 25100 CE @ 145 SL 110 T1 190 T2 230', createdAt: 'Today 09:42' },
  { id: 't2', channel: 'COMEBACK', text: 'BUY RELIANCE @ 1320 SL 1295 T1 1360 T2 1395', createdAt: 'Today 10:15' },
];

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
  const [channelTab, setChannelTab] = useState<'ALL' | 'AI-ZTH' | 'COMEBACK' | 'PASTED'>('ALL');
  const [tipFeed, setTipFeed] = useState<TipFeedItem[]>(DEFAULT_TIPS);
  const [screenshotUrl, setScreenshotUrl] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [placing, setPlacing] = useState(false);

  useEffect(() => {
    try {
      const saved = localStorage.getItem('atp_tip_history');
      if (saved) setTipFeed(JSON.parse(saved) as TipFeedItem[]);
    } catch {
      // ignore
    }
  }, []);

  const parsed = useMemo(() => parseTipText(rawTip), [rawTip]);
  const visibleFeed = useMemo(
    () => (channelTab === 'ALL' ? tipFeed : tipFeed.filter((t) => t.channel === channelTab)),
    [tipFeed, channelTab],
  );

  async function onPlaceParsedTip() {
    if (!parsed) return;
    setPlacing(true);
    setStatusMsg(null);
    try {
      const accRes = await apiClient.listPaperAccounts();
      let acc = accRes.data[0];
      if (!acc) acc = (await apiClient.createPaperAccount('Virtual Desk')).data;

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
      const res = await submitOrderWithConfirm({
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
      setStatusMsg(`Tip order ${res.data.status}: ${parsed.side} ${orderSymbol} x${res.data.quantity} @ ₹${res.data.fillPrice ?? price}`);
      const newEntry: TipFeedItem = {
        id: `tip-${Date.now()}`,
        channel: 'PASTED',
        text: rawTip.trim(),
        createdAt: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }),
      };
      const nextFeed: TipFeedItem[] = [newEntry, ...tipFeed].slice(0, 20);
      setTipFeed(nextFeed);
      try {
        localStorage.setItem('atp_tip_history', JSON.stringify(nextFeed));
      } catch {
        // ignore
      }
    } catch (err) {
      setStatusMsg(`Error: ${(err as Error).message}`);
    } finally {
      setPlacing(false);
    }
  }

  return (
    <div style={{ display: 'grid', gap: 20 }}>
      <div>
        <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginBottom: 4 }}>Home &rsaquo; Trading tips</div>
        <h1 style={{ margin: 0, fontSize: '1.75rem', fontWeight: 500 }}>Trading tips</h1>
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

            <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: 10, display: 'grid', gap: 8 }}>
              <label style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                Upload Tip Screenshot (Telegram / WhatsApp)
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) setScreenshotUrl(URL.createObjectURL(file));
                  }}
                  style={{ display: 'block', marginTop: 6, fontSize: '0.75rem', color: 'var(--text-primary)' }}
                />
              </label>
              {screenshotUrl && (
                <img
                  src={screenshotUrl}
                  alt="Uploaded tip preview"
                  style={{ maxHeight: 160, borderRadius: 8, border: '1px solid var(--border-subtle)', objectFit: 'contain' }}
                />
              )}
            </div>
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

      <Card title="Channel Feed & Tip History" subtitle="Click any tip to load it into the parser">
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 12 }}>
          {(['ALL', 'AI-ZTH', 'COMEBACK', 'PASTED'] as const).map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setChannelTab(c)}
              style={{
                height: 30,
                padding: '0 10px',
                borderRadius: 6,
                border: `1px solid ${channelTab === c ? 'var(--border-strong)' : 'var(--border-subtle)'}`,
                backgroundColor: channelTab === c ? 'var(--bg-elevated)' : 'transparent',
                color: channelTab === c ? 'var(--text-primary)' : 'var(--text-secondary)',
                fontSize: '0.75rem',
              }}
            >
              {c}
            </button>
          ))}
        </div>
        <div style={{ display: 'grid', gap: 8 }} className="tabular-nums">
          {visibleFeed.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setRawTip(item.text)}
              style={{
                textAlign: 'left',
                padding: 10,
                borderRadius: 8,
                backgroundColor: 'var(--bg-elevated)',
                border: '1px solid var(--border-subtle)',
                color: 'var(--text-primary)',
                display: 'flex',
                justifyContent: 'space-between',
                gap: 12,
                fontSize: '0.8125rem',
              }}
            >
              <span>
                <strong style={{ fontWeight: 500, color: 'var(--text-secondary)' }}>[{item.channel}]</strong> {item.text}
              </span>
              <span style={{ color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>{item.createdAt}</span>
            </button>
          ))}
        </div>
      </Card>
      <Card title="How tips become orders" subtitle="Parser & risk rules">
        <div style={{ display: 'grid', gap: 6, fontSize: '0.8125rem', color: 'var(--text-secondary)' }}>
          <div>• <strong>@ / near / above X</strong> sets the reference entry price (or uses live option LTP when available).</div>
          <div>• <strong>SL</strong> and <strong>T1 / T2 / T3</strong> automatically attach bracket protection and trailing SL.</div>
          <div>• <strong>Quantity</strong> is calculated in whole NSE lots from your Amount per trade setting.</div>
        </div>
      </Card>
    </div>
  );
}
