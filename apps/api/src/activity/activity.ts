import { ActivityItemDto, paperExitText, paperSymbolLabel } from '@atp/types';

export const ACTIVITY_LIMIT = 60;

export interface ActivitySources {
  orders: Array<{
    symbol: string;
    side: string;
    quantity: number;
    status: string;
    fillPrice?: number;
    requestedPrice: number;
    clientOrderId?: string;
    exitReason?: string;
    filledAt?: Date;
    createdAt: Date;
  }>;
  notifications: Array<{ title: string; message: string; category?: string; createdAt: Date }>;
  scans: Array<{ at: Date; scanned: number; found: number; rejected: number }>;
  rejections: Array<{ symbol: string; reason: string; rejectedAt: Date }>;
}

const STATUS: Record<string, string> = { FILLED: 'Order filled', PENDING: 'Order waiting', CANCELLED: 'Order cancelled', REJECTED: 'Order rejected' };

/** One time-ordered feed of what happened: orders, alerts, scans and what the scanner turned down. */
export function buildActivity({ orders, notifications, scans, rejections }: ActivitySources): ActivityItemDto[] {
  const entry = (at: Date, group: ActivityItemDto['group'], title: string, detail: string): ActivityItemDto => ({
    at: at.toISOString(),
    group,
    title,
    detail,
  });

  return [
    ...orders.map((o) => {
      const label = paperSymbolLabel(o.symbol);
      const what = o.status === 'FILLED' && o.exitReason ? paperExitText(o.exitReason) : (STATUS[o.status] ?? o.status);
      return entry(
        o.filledAt ?? o.createdAt,
        o.clientOrderId?.startsWith('tip-') ? 'TIPS' : 'ORDERS',
        `${what} · ${label}`,
        `${o.side} ${o.quantity} ${label} at ₹${o.fillPrice ?? o.requestedPrice}`,
      );
    }),
    // Fill alerts repeat the order rows.
    ...notifications.filter((n) => n.category !== 'FILLS').map((n) => entry(n.createdAt, 'RADAR', n.title, n.message)),
    ...scans.map((s) => entry(s.at, 'RADAR', 'Scan', `${s.scanned} scanned · ${s.found} setups · ${s.rejected} rejected`)),
    ...rejections.map((r) => entry(r.rejectedAt, 'RADAR', `Rejected · ${r.symbol}`, r.reason.replace(/_/g, ' '))),
  ]
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, ACTIVITY_LIMIT);
}
