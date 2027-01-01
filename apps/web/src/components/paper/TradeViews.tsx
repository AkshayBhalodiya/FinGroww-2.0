'use client';

import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';
import { PaperEntryReason, PaperHolding, PaperRoundTrip, paperExitText, paperSymbolLabel, looksLikeCorporateAction } from '@atp/types';

const money = (n: number) => `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const signed = (n: number) => `${n >= 0 ? '+' : '−'}${money(Math.abs(n))}`;
const tone = (n: number) => (n >= 0 ? 'var(--bullish)' : 'var(--bearish)');
const time = (iso: string) =>
  new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

export function heldFor(from: string, to: number | string): string {
  const minutes = Math.max(0, Math.round((new Date(to).getTime() - new Date(from).getTime()) / 60_000));
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
  return `${Math.floor(minutes / 1440)} days`;
}

const muted: React.CSSProperties = { color: 'var(--text-muted)', fontSize: '0.75rem' };

function Stat({ label, value, sub, color }: { label: string; value: string; sub?: string; color?: string }) {
  return (
    <div style={{ display: 'grid', gap: 2, alignContent: 'start' }}>
      <span style={muted}>{label}</span>
      <span style={{ fontSize: '1rem', fontWeight: 500, color: color ?? 'var(--text-primary)' }}>{value}</span>
      {sub && <span style={muted}>{sub}</span>}
    </div>
  );
}

function Why({ why, open }: { why?: PaperEntryReason; open?: boolean }) {
  if (!why) return <div style={muted}>No reason saved for this buy.</div>;
  return (
    <details open={open} style={{ fontSize: '0.8125rem' }}>
      <summary style={{ cursor: 'pointer', fontWeight: 500, color: 'var(--text-primary)' }}>
        Why AI bought: {why.strategy.replace(/_/g, ' ')}
        {why.score ? ` · score ${why.score}/100` : ''}
        {why.timeframe ? ` · ${why.timeframe} chart` : ''}
      </summary>
      <ul style={{ margin: '8px 0 0', paddingLeft: 18, color: 'var(--text-secondary)', display: 'grid', gap: 4 }}>
        {why.points.map((point) => (
          <li key={point}>{point}</li>
        ))}
      </ul>
    </details>
  );
}

/** Stop, buy, current and target prices on one line. */
function PriceLine({ stop, buy, now, target }: { stop: number; buy: number; now: number; target: number }) {
  const low = Math.min(stop, now);
  const span = Math.max(target, now) - low || 1;
  const at = (v: number) => `${((v - low) / span) * 100}%`;
  const dot = (v: number, color: string, label: string) => (
    <span
      title={`${label} ${money(v)}`}
      style={{ position: 'absolute', left: at(v), top: -4, width: 12, height: 12, marginLeft: -6, borderRadius: '50%', background: color }}
    />
  );
  return (
    <div>
      <div style={{ position: 'relative', height: 4, borderRadius: 2, background: 'var(--border-subtle)', margin: '6px 6px' }}>
        {dot(stop, 'var(--bearish)', 'Stop loss')}
        {dot(buy, 'var(--text-secondary)', 'Bought at')}
        {dot(target, 'var(--bullish)', 'Target')}
        {dot(now, 'var(--text-primary)', 'Price now')}
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', ...muted }}>
        <span>Red: stop loss</span>
        <span>Grey: buy price · White: price now</span>
        <span>Green: target</span>
      </div>
    </div>
  );
}

export interface HoldingView extends PaperHolding {
  ltp: number;
  /** Cash put into the trade: full value for stocks and options, margin for futures. */
  invested: number;
  underlyingNow?: number;
}

export function HoldingCard({ h, closeDisabled, onClose }: { h: HoldingView; closeDisabled: boolean; onClose: () => void }) {
  const pnl = (h.ltp - h.averagePrice) * h.quantity;
  const percent = h.invested > 0 ? (pnl / h.invested) * 100 : 0;
  const stopResult = h.stopLoss ? (h.stopLoss - h.averagePrice) * h.quantity : undefined;
  const targetResult = h.targetPrice ? (h.targetPrice - h.averagePrice) * h.quantity : undefined;
  const moved =
    h.why?.underlyingPrice && h.underlyingNow
      ? ((h.underlyingNow - h.why.underlyingPrice) / h.why.underlyingPrice) * 100
      : undefined;

  return (
    <div className="tabular-nums" style={{ display: 'grid', gap: 14, padding: 16, borderRadius: 12, background: 'var(--bg-elevated)', border: '1px solid var(--border-subtle)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
        <div>
          <div style={{ fontWeight: 500, fontSize: '1rem', color: 'var(--text-primary)' }}>{paperSymbolLabel(h.symbol)}</div>
          <div style={muted}>
            Bought {time(h.openedAt)} · held {heldFor(h.openedAt, Date.now())} · {h.quantity} qty
          </div>
        </div>
        <div style={{ textAlign: 'right' }}>
          <div style={{ fontSize: '1.25rem', fontWeight: 500, color: tone(pnl) }}>{signed(pnl)}</div>
          <div style={{ fontSize: '0.75rem', color: tone(pnl) }}>
            {pnl >= 0 ? 'Profit' : 'Loss'} now ({percent >= 0 ? '+' : ''}{percent.toFixed(2)}%)
          </div>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 12 }}>
        <Stat label="Money used" value={money(h.invested)} sub={`charges ${money(h.buyCharges)}`} />
        <Stat label="Bought at" value={money(h.averagePrice)} />
        <Stat label="Price now" value={money(h.ltp)} color={tone(h.ltp - h.averagePrice)} />
        <Stat
          label="Target (sells in profit)"
          value={h.targetPrice ? money(h.targetPrice) : 'Strategy rule'}
          sub={targetResult !== undefined ? `${signed(targetResult)} if reached` : undefined}
        />
        <Stat
          label={h.trailingSl ? 'Stop loss (moves up in profit)' : 'Stop loss'}
          value={h.stopLoss ? money(h.stopLoss) : 'None'}
          sub={stopResult !== undefined ? `${signed(stopResult)} if hit` : undefined}
        />
      </div>

      {paperSymbolLabel(h.symbol) !== h.symbol && (
        <p style={{ margin: 0, fontSize: '0.8125rem', color: 'var(--warning)' }}>
          Option and future prices here are calculated, not market prices. Your broker will show a different price, so this profit or loss
          is only an estimate.
        </p>
      )}
      {h.stopLoss && looksLikeCorporateAction(h.ltp, h.stopLoss) && (
        <p style={{ margin: 0, fontSize: '0.8125rem', color: 'var(--warning)' }}>
          The price is far below the stop loss. This is usually a stock split or bonus, so it was not sold automatically. The loss shown here
          may not be real: check the news before you sell.
        </p>
      )}
      {h.stopLoss && h.targetPrice ? <PriceLine stop={h.stopLoss} buy={h.averagePrice} now={h.ltp} target={h.targetPrice} /> : null}

      {moved !== undefined && h.why && (
        <div style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)' }}>
          {h.why.underlying} was {money(h.why.underlyingPrice!)} when bought, now {money(h.underlyingNow!)}{' '}
          <span style={{ color: tone(moved) }}>({moved >= 0 ? '+' : ''}{moved.toFixed(2)}%)</span>
        </div>
      )}

      <Why why={h.why} open />

      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
        <Link
          href={`/chart/${encodeURIComponent(h.symbol.replace(/-\d{8}.*$/, ''))}`}
          style={{ display: 'inline-flex', alignItems: 'center', gap: 4, height: 32, padding: '0 10px', borderRadius: 6, border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)', textDecoration: 'none', fontSize: '0.75rem' }}
        >
          See market chart
          <ArrowUpRight size={14} strokeWidth={1.5} />
        </Link>
        <button
          type="button"
          disabled={closeDisabled}
          onClick={onClose}
          style={{ height: 32, padding: '0 12px', borderRadius: 6, border: 'none', background: 'var(--bearish)', color: '#fff', fontWeight: 500, fontSize: '0.75rem' }}
        >
          Sell now
        </button>
      </div>
    </div>
  );
}

export function ClosedTrades({ trades }: { trades: PaperRoundTrip[] }) {
  const days = new Map<string, PaperRoundTrip[]>();
  for (const t of trades) {
    const day = new Date(t.soldAt).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
    days.set(day, [...(days.get(day) ?? []), t]);
  }
  const total = trades.reduce((sum, t) => sum + t.pnl, 0);
  const wins = trades.filter((t) => t.pnl > 0).length;

  return (
    <div className="tabular-nums" style={{ display: 'grid', gap: 16 }}>
      <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap' }}>
        <Stat label="Total after charges" value={signed(total)} color={tone(total)} />
        <Stat label="Trades closed" value={String(trades.length)} />
        <Stat label="In profit / in loss" value={`${wins} / ${trades.length - wins}`} />
      </div>
      {[...days.entries()].map(([day, rows]) => {
        const dayTotal = rows.reduce((sum, t) => sum + t.pnl, 0);
        return (
          <div key={day} style={{ display: 'grid', gap: 8 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8125rem', fontWeight: 500 }}>
              <span style={{ color: 'var(--text-secondary)' }}>{day}</span>
              <span style={{ color: tone(dayTotal) }}>{signed(dayTotal)}</span>
            </div>
            {rows.map((t) => (
              <div key={t.id} style={{ display: 'grid', gap: 10, padding: 16, borderRadius: 12, background: 'var(--bg-elevated)', border: '1px solid var(--border-subtle)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                  <span style={{ fontWeight: 500, color: 'var(--text-primary)' }}>{paperSymbolLabel(t.symbol)}</span>
                  <span style={{ fontWeight: 500, color: tone(t.pnl) }}>
                    {t.pnl >= 0 ? 'Profit' : 'Loss'} {signed(t.pnl)} ({t.pnlPercent >= 0 ? '+' : ''}{t.pnlPercent}%)
                  </span>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 12 }}>
                  <Stat label={`Bought ${time(t.boughtAt)}`} value={money(t.buyPrice)} sub={`${t.quantity} qty = ${money(t.buyPrice * t.quantity)}`} />
                  <Stat label={`Sold ${time(t.soldAt)}`} value={money(t.sellPrice)} sub={`charges ${money(t.charges)}`} />
                  <Stat label="Held for" value={heldFor(t.boughtAt, t.soldAt)} />
                  <Stat label="Why sold" value={paperExitText(t.exitReason)} />
                </div>
                <Why why={t.why} />
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}
