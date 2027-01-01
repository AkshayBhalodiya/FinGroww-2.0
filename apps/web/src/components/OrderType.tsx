'use client';

export type OrderKind = 'MARKET' | 'LIMIT' | 'STOP' | 'STOP_LIMIT';
export type OrderPrices = { kind: OrderKind; limit: string; trigger: string };

export const marketOrder: OrderPrices = { kind: 'MARKET', limit: '', trigger: '' };

const KINDS: Array<[OrderKind, string]> = [['MARKET', 'Market'], ['LIMIT', 'Limit'], ['STOP', 'Stop'], ['STOP_LIMIT', 'Stop-limit']];
const needsTrigger = (kind: OrderKind) => kind === 'STOP' || kind === 'STOP_LIMIT';
const needsLimit = (kind: OrderKind) => kind === 'LIMIT' || kind === 'STOP_LIMIT';

/** The price fields of an order, or null while a needed price is missing. A stop order trades at market once triggered. */
export function orderPrices({ kind, limit, trigger }: OrderPrices, marketPrice: number) {
  if (needsTrigger(kind) && !(Number(trigger) > 0)) return null;
  if (needsLimit(kind) && !(Number(limit) > 0)) return null;
  return {
    orderType: needsLimit(kind) ? ('LIMIT' as const) : ('MARKET' as const),
    requestedPrice: needsLimit(kind) ? Number(limit) : kind === 'STOP' ? Number(trigger) : marketPrice,
    triggerPrice: needsTrigger(kind) ? Number(trigger) : undefined,
  };
}

/** How a placed order is named in order lists. */
export const orderLabel = (o: { orderType: 'MARKET' | 'LIMIT'; triggerPrice?: number }) =>
  !o.triggerPrice ? o.orderType : o.orderType === 'LIMIT' ? 'STOP-LIMIT' : 'STOP';

const input = { height: 34, padding: '0 10px', borderRadius: 6, backgroundColor: 'var(--bg-elevated)', color: 'var(--text-primary)', border: '1px solid var(--border-subtle)', width: '100%', minWidth: 0 } as const;

export function OrderTypeFields({ value, onChange }: { value: OrderPrices; onChange: (next: OrderPrices) => void }) {
  return (
    <div style={{ display: 'grid', gap: 8 }}>
      <div role="group" aria-label="Order type" style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 6 }}>
        {KINDS.map(([kind, label]) => (
          <button
            key={kind}
            type="button"
            aria-pressed={value.kind === kind}
            onClick={() => onChange({ ...value, kind })}
            style={{ height: 30, borderRadius: 6, border: `1px solid ${value.kind === kind ? 'var(--border-strong)' : 'var(--border-subtle)'}`, backgroundColor: value.kind === kind ? 'var(--bg-elevated)' : 'transparent', color: value.kind === kind ? 'var(--text-primary)' : 'var(--text-secondary)', fontSize: '0.75rem', whiteSpace: 'nowrap' }}
          >
            {label}
          </button>
        ))}
      </div>
      {value.kind !== 'MARKET' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(100px, 1fr))', gap: 8 }}>
          {needsTrigger(value.kind) && (
            <label style={{ display: 'grid', gap: 4 }}>
              <span>Trigger price</span>
              <input type="number" min={0} step={0.05} value={value.trigger} onChange={(e) => onChange({ ...value, trigger: e.target.value })} style={input} />
            </label>
          )}
          {needsLimit(value.kind) && (
            <label style={{ display: 'grid', gap: 4 }}>
              <span>Limit price</span>
              <input type="number" min={0} step={0.05} value={value.limit} onChange={(e) => onChange({ ...value, limit: e.target.value })} style={input} />
            </label>
          )}
        </div>
      )}
      {needsTrigger(value.kind) && (
        <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
          Buys trigger when the price rises to this level, sells when it falls to it. The order waits until the end of the day.
        </div>
      )}
    </div>
  );
}
