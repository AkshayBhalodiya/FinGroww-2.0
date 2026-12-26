import { PaperAutomationService } from './paper-automation.service';
import { FakeBars, FakeOrders, FakeQuotes, MemoryStore, risingSeries } from './paper-automation.fakes';

const ACCOUNT = 'acc1';
const USER = 'u1';
const ENV = { PAPER_AUTOMATION_ENABLED: 'true', NODE_ENV: 'development' };
const MON_0930 = new Date('2026-11-02T04:00:00.000Z'); // 09:30 IST, Monday
const MON_0945 = new Date('2026-11-02T04:15:00.000Z'); // 09:45 IST
const MON_1515 = new Date('2026-11-02T09:45:00.000Z'); // 15:15 IST

function setup(env: NodeJS.ProcessEnv = ENV) {
  const store = new MemoryStore();
  const orders = new FakeOrders();
  const quotes = new FakeQuotes();
  const bars = new FakeBars();
  store.settings.set(ACCOUNT, { accountId: ACCOUNT, userId: USER, enabled: true, symbols: ['TEST'], quantity: 1 });
  store.cash.set(ACCOUNT, 100000);
  const svc = new PaperAutomationService(store, orders, quotes, bars, undefined, env);
  return { store, orders, quotes, bars, svc };
}

function readyToBuy(t: ReturnType<typeof setup>) {
  t.bars.bars = risingSeries(60, MON_0930.toISOString());
  t.quotes.prices.set('TEST', { price: 107.5, asOf: MON_0945 });
}

describe('PaperAutomationService.tick', () => {
  it('is disabled by the flag or in production, and submits nothing (D3)', async () => {
    for (const env of [
      { PAPER_AUTOMATION_ENABLED: 'false', NODE_ENV: 'development' },
      { PAPER_AUTOMATION_ENABLED: 'true', NODE_ENV: 'production' },
    ]) {
      const t = setup(env);
      readyToBuy(t);
      expect(await t.svc.tick(MON_0945, USER, ACCOUNT)).toEqual({ action: 'NONE', reason: 'AUTOMATION_DISABLED' });
      expect(t.orders.calls).toHaveLength(0);
    }
  });

  it('an account without automation enabled does nothing', async () => {
    const t = setup();
    readyToBuy(t);
    t.store.settings.set(ACCOUNT, { ...t.store.settings.get(ACCOUNT)!, enabled: false });
    expect(await t.svc.tick(MON_0945, USER, ACCOUNT)).toEqual({ action: 'NONE', reason: 'AUTOMATION_OFF' });
  });

  it('a holiday blocks entries with MARKET_HOLIDAY (Review Focus 5)', async () => {
    const t = setup();
    readyToBuy(t);
    t.store.holidays.add('2026-11-02');
    expect(await t.svc.tick(MON_0945, USER, ACCOUNT)).toEqual({ action: 'NONE', reason: 'MARKET_HOLIDAY' });
    expect(t.orders.calls).toHaveLength(0);
  });

  it('a valid setup enters once through submitOrder with clientOrderId from the signal id', async () => {
    const t = setup();
    readyToBuy(t);
    expect(await t.svc.tick(MON_0945, USER, ACCOUNT)).toEqual({ action: 'ENTERED' });
    expect(t.orders.calls).toHaveLength(1);
    const call = t.orders.calls[0];
    expect(call.payload.side).toBe('BUY');
    expect(call.payload.quantity).toBe(1);
    expect(call.payload.clientOrderId).toBe(`auto-${t.store.signals[0].id}`);
    expect(t.store.signals[0].status).toBe('OPEN');
  });

  it('a retried tick cannot double-enter the same bar', async () => {
    const t = setup();
    readyToBuy(t);
    await t.svc.tick(MON_0945, USER, ACCOUNT);
    expect(await t.svc.tick(MON_0945, USER, ACCOUNT)).toEqual({ action: 'NONE', reason: 'ALREADY_SIGNALLED' });
    expect(t.orders.calls).toHaveLength(1);
  });

  it('an active cooldown blocks entry, is recorded, and submits nothing (Review Focus 3)', async () => {
    const t = setup();
    readyToBuy(t);
    t.store.risk.set(USER, {
      consecutiveLosses: 2,
      cooldownUntil: new Date(MON_0945.getTime() + 10 * 60_000),
      dayKey: '2026-11-02',
      dayStartCapital: 100000,
      dayPnl: 0,
      openPositions: 0,
    });
    expect(await t.svc.tick(MON_0945, USER, ACCOUNT)).toEqual({ action: 'NONE', reason: 'COOLDOWN_ACTIVE' });
    expect(t.orders.calls).toHaveLength(0);
    expect(t.store.signals.some((s) => s.kind === 'REJECTION' && s.reason === 'COOLDOWN_ACTIVE')).toBe(true);
  });

  it('an open position at 15:15 IST is squared off (Review Focus 4)', async () => {
    const t = setup();
    const opened = await t.store.createSignal({
      key: 'k-open', accountId: ACCOUNT, userId: USER, symbol: 'TEST', kind: 'ENTRY', status: 'OPEN', reason: 'ENTRY',
      quantity: 1, entry: 100, stop: 98, target: 104, openedAt: MON_0930, barTime: MON_0930,
    });
    t.quotes.prices.set('TEST', { price: 101, asOf: MON_1515 });
    expect(await t.svc.tick(MON_1515, USER, ACCOUNT)).toEqual({ action: 'EXITED', reason: 'INTRADAY_AUTO_SQUAREOFF' });
    expect(t.orders.calls[0].payload.side).toBe('SELL');
    expect(t.orders.calls[0].payload.clientOrderId).toBe(`exit-${opened!.id}`);
    expect(await t.store.openEntries(ACCOUNT)).toHaveLength(0);
  });

  it('no quote at 15:15 IST still squares off at the last known price (Review Focus 4)', async () => {
    const t = setup();
    await t.store.createSignal({
      key: 'k-noquote', accountId: ACCOUNT, userId: USER, symbol: 'TEST', kind: 'ENTRY', status: 'OPEN', reason: 'ENTRY',
      quantity: 1, entry: 100, stop: 98, target: 104, openedAt: MON_0930, barTime: MON_0930,
    });
    t.store.signals[0].lastPrice = 101;
    // No quote for TEST at all.
    expect(await t.svc.tick(MON_1515, USER, ACCOUNT)).toEqual({ action: 'EXITED', reason: 'INTRADAY_AUTO_SQUAREOFF' });
    expect(t.orders.calls[0].payload.requestedPrice).toBe(101);
    expect(await t.store.openEntries(ACCOUNT)).toHaveLength(0);
  });
it('a stale quote on a valid setup is refused and recorded as STALE_FEED (Review Focus 2)', async () => {
    const t = setup();
    readyToBuy(t);
    t.quotes.prices.set('TEST', { price: 107.5, asOf: new Date(MON_0945.getTime() - 120_000) });
    expect(await t.svc.tick(MON_0945, USER, ACCOUNT)).toEqual({ action: 'NONE', reason: 'STALE_FEED' });
    expect(t.orders.calls).toHaveLength(0);
    expect(t.store.signals.some((s) => s.kind === 'REJECTION' && s.reason === 'STALE_FEED' && s.status === 'REJECTED')).toBe(true);
  });
});
