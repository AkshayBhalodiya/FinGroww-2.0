import { PaperAutomationService } from './paper-automation.service';
import { FakeBars, FakeOrders, FakeQuotes, MemoryStore } from './paper-automation.fakes';

const ACCOUNT = 'acc1';
const USER = 'u1';
const ENV = { PAPER_AUTOMATION_ENABLED: 'true', NODE_ENV: 'development' };

function setup() {
  const store = new MemoryStore();
  const orders = new FakeOrders();
  orders.owners = { [ACCOUNT]: USER, acc2: 'u2' };
  store.settings.set(ACCOUNT, { accountId: ACCOUNT, userId: USER, enabled: true, symbols: ['TEST'], quantity: 1 });
  store.settings.set('acc2', { accountId: 'acc2', userId: 'u2', enabled: true, symbols: ['OTHER'], quantity: 1 });
  const svc = new PaperAutomationService(store, orders, new FakeQuotes(), new FakeBars(), undefined, ENV);
  return { store, svc };
}

const openEntry = (accountId: string, userId: string, symbol: string) => ({
  id: `sig-${symbol}`,
  key: `k-${symbol}`,
  accountId,
  userId,
  symbol,
  kind: 'ENTRY',
  status: 'OPEN',
  reason: 'BREAKOUT',
  quantity: 5,
  entry: 100,
  stop: 98,
  target: 103,
  highestSinceEntry: 101,
  lastPrice: 101,
  openedAt: new Date('2026-11-02T04:00:00Z'),
  barTime: null,
  exitReason: null,
});

describe('paper session snapshot (Phase 5 Task 5, P7)', () => {
  it('returns the caller\'s own session, labelled SIMULATED, with its enabled symbols', async () => {
    const { svc } = setup();

    const snap = await svc.sessionSnapshot(USER, ACCOUNT);

    expect(snap).toMatchObject({ accountId: ACCOUNT, label: 'SIMULATED', enabled: true, symbols: ['TEST'], openPositions: [] });
    expect(typeof snap.snapshotAt).toBe('string');
  });

  it('returns an empty snapshot for another user\'s account, and reveals none of its settings (Review Focus 5)', async () => {
    const { svc } = setup();

    const snap = await svc.sessionSnapshot(USER, 'acc2');

    expect(snap).toMatchObject({ accountId: null, enabled: false, symbols: [], openPositions: [] });
    expect(JSON.stringify(snap)).not.toContain('OTHER');
  });

  it('returns an empty snapshot for an unknown account', async () => {
    const { svc } = setup();

    const snap = await svc.sessionSnapshot(USER, 'no-such-account');

    expect(snap).toMatchObject({ accountId: null, openPositions: [] });
  });

  it('lists only open entries of the caller\'s account', async () => {
    const { store, svc } = setup();
    store.signals.push(openEntry(ACCOUNT, USER, 'RELIANCE') as never, openEntry('acc2', 'u2', 'SECRETCO') as never);

    const snap = await svc.sessionSnapshot(USER, ACCOUNT);

    expect(snap.openPositions).toEqual([
      { symbol: 'RELIANCE', quantity: 5, entry: 100, stop: 98, target: 103, lastPrice: 101, status: 'OPEN' },
    ]);
    expect(JSON.stringify(snap)).not.toContain('SECRETCO');
  });
});
