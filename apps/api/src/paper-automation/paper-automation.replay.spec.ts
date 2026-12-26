import { OhlcvBar } from '../strategy/indicators';
import { istParts } from '../strategy/session-calendar';
import { PaperAutomationService } from './paper-automation.service';
import { FakeBars, FakeOrders, FakeQuotes, MemoryStore } from './paper-automation.fakes';
import input from '../strategy/fixtures/input-bars.json';

const frozen = (Array.isArray(input) ? input : (input as { bars: OhlcvBar[] }).bars) as OhlcvBar[];
const ACCOUNT = 'acc1';
const USER = 'u1';
const SQUARE_OFF = 15 * 60 + 15;

/** Deterministic trending sessions: 8 IST days, 25 bars each from 09:15, rising 0.05 per bar, every third bar 2x volume. */
function trendingSessions(): OhlcvBar[] {
  const out: OhlcvBar[] = [];
  for (let d = 0; d < 8; d++) {
    const start = Date.parse(`2026-11-${String(2 + d).padStart(2, '0')}T09:15:00+05:30`);
    for (let i = 0; i < 25; i++) {
      const close = 100 + 0.05 * (d * 25 + i);
      out.push({
        openTime: new Date(start + i * 15 * 60_000).toISOString(),
        open: close, high: close + 0.5, low: close - 0.5, close,
        volume: i % 3 === 2 ? 200 : 100, isClosed: true,
      });
    }
  }
  return out;
}

async function replay(bars: OhlcvBar[], priceOf: (b: OhlcvBar) => number) {
  const store = new MemoryStore();
  const orders = new FakeOrders();
  const quotes = new FakeQuotes();
  const feed = new FakeBars();
  feed.bars = bars;
  store.settings.set(ACCOUNT, { accountId: ACCOUNT, userId: USER, enabled: true, symbols: ['REPLAY'], quantity: 1 });
  store.cash.set(ACCOUNT, 100000);
  const svc = new PaperAutomationService(store, orders, quotes, feed, undefined, {
    PAPER_AUTOMATION_ENABLED: 'true',
    NODE_ENV: 'development',
  });

  const days = [...new Set(bars.map((b) => istParts(new Date(b.openTime)).ymd))];
  let ticks = 0;
  for (const ymd of days) {
    const midnightIst = Date.parse(`${ymd}T00:00:00+05:30`);
    for (let minute = 9 * 60 + 30; minute <= 15 * 60 + 30; minute += 15) {
      const now = new Date(midnightIst + minute * 60_000);
      const closed = await feed.getClosedBars15m('REPLAY', now);
      if (!closed || closed.length === 0) continue;
      quotes.prices.set('REPLAY', { price: priceOf(closed[closed.length - 1]), asOf: now });
      await svc.tick(now, USER, ACCOUNT);
      ticks++;

      for (const s of store.signals.filter((x) => x.kind === 'ENTRY' && x.barTime)) {
        // The bar used must have completed before the tick that entered on it (no look-ahead).
        expect(s.barTime!.getTime() + 15 * 60_000).toBeLessThanOrEqual(now.getTime());
      }
      if (istParts(now).minutes >= SQUARE_OFF) {
        // Every entry is closed by the 15:15 tick (Review Focus 4).
        expect(await store.openEntries(ACCOUNT)).toHaveLength(0);
      }
    }
  }

  const buys = orders.calls.filter((c) => c.payload.side === 'BUY');
  const sells = orders.calls.filter((c) => c.payload.side === 'SELL');
  for (const call of buys) {
    const entered = store.signals.find((s) => `auto-${s.id}` === call.payload.clientOrderId)!;
    // No entry at or after 15:15 IST (Review Focus 4).
    expect(istParts(new Date(entered.openedAt)).minutes).toBeLessThan(SQUARE_OFF);
  }
  return { ticks, entries: buys.length, exits: sells.length, open: (await store.openEntries(ACCOUNT)).length };
}

describe('paper automation replay', () => {
  it('frozen fixture day: invariants hold (may produce no entries, as the data has no setup)', async () => {
    const r = await replay(frozen, (b) => b.close);
    expect(r.ticks).toBeGreaterThan(0);
    expect(r.entries).toBe(r.exits + r.open);
  });

  it('trending sessions: entries happen and every one is closed by 15:15 (non-vacuous)', async () => {
    const r = await replay(trendingSessions(), (b) => b.high + 0.1);
    expect(r.entries).toBeGreaterThan(0);
    expect(r.open).toBe(0);
    expect(r.entries).toBe(r.exits);
  });
});
