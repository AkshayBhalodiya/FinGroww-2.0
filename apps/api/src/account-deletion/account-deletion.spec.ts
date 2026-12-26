import mongoose, { Connection, Types } from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
// The worker job lives in apps/worker (no test runner there, and no new packages allowed), so the spec sits here.
import { DELETION_GRACE_DAYS, runAccountDeletion } from '../../../worker/src/account-deletion';

jest.setTimeout(180_000);

type Db = Parameters<typeof runAccountDeletion>[0];

const DAY_MS = 86_400_000;
const now = new Date('2026-12-26T06:00:00Z');
const daysAgo = (n: number) => new Date(now.getTime() - n * DAY_MS);

describe('account deletion job (Phase 3 Task 5, D4)', () => {
  let mongod: MongoMemoryServer;
  let conn: Connection;
  let db: Db;

  beforeAll(async () => {
    mongod = await MongoMemoryServer.create();
    conn = await mongoose.createConnection(mongod.getUri()).asPromise();
    db = conn.db as unknown as Db; // same native handle the job receives
  });

  afterAll(async () => {
    await conn?.close();
    await mongod?.stop();
  });

  beforeEach(async () => {
    await db.dropDatabase();
  });

  async function seedUser(deletionRequestedAt: Date | undefined, label: string) {
    const userId = new Types.ObjectId();
    const accountId = new Types.ObjectId();
    await db.collection('users').insertOne({
      _id: userId,
      email: `${label}@example.com`,
      passwordHash: 'hash',
      displayName: label,
      role: 'FREE',
      status: 'ACTIVE',
      ...(deletionRequestedAt ? { deletionRequestedAt } : {}),
    });
    await db.collection('paperAccounts').insertOne({ _id: accountId, userId, cashBalance: 1000 });
    await db.collection('paperOrders').insertOne({ accountId, userId, symbol: 'RELIANCE', status: 'FILLED' });
    await db.collection('paperLedgerEntries').insertOne({ accountId, amount: 10 });
    await db.collection('journalEntries').insertOne({ userId, note: 'x' });
    await db.collection('watchlists').insertOne({ userId, name: 'w' });
    await db.collection('alertRules').insertOne({ userId, symbol: 'TCS' });
    await db.collection('authSessions').insertOne({ userId, refreshTokenHash: 'h' });
    return userId;
  }

  it('hard-deletes a user whose request is older than the grace period, with related rows', async () => {
    expect(DELETION_GRACE_DAYS).toBe(14);
    const due = await seedUser(daysAgo(15), 'due');

    const result = await runAccountDeletion(db, now);

    expect(result.deleted).toBe(1);
    expect(await db.collection('users').countDocuments({ _id: due })).toBe(0);
    for (const c of ['paperAccounts', 'paperOrders', 'paperLedgerEntries', 'journalEntries', 'watchlists', 'alertRules', 'authSessions']) {
      expect(await db.collection(c).countDocuments({})).toBe(0);
    }
  });

  it('writes one audit record per deletion with no personal data', async () => {
    const userId = await seedUser(daysAgo(20), 'audited');
    await runAccountDeletion(db, now);

    const audit = await db.collection('auditLogs').find({ action: 'ACCOUNT_HARD_DELETED' }).toArray();
    expect(audit).toHaveLength(1);
    expect(audit[0].targetId).toBe(userId.toString());
    expect(JSON.stringify(audit[0])).not.toContain('@example.com');
  });

  it('keeps a user whose request is inside the grace period', async () => {
    const recent = await seedUser(daysAgo(5), 'recent');
    const result = await runAccountDeletion(db, now);

    expect(result.deleted).toBe(0);
    expect(await db.collection('users').countDocuments({ _id: recent })).toBe(1);
  });

  it('skips a user who logged in during the grace period: the request was cleared, so the job does not delete (Review Focus 5)', async () => {
    const userId = await seedUser(daysAgo(15), 'returning');
    // What AuthService.login does for a user with a pending request.
    await db.collection('users').updateOne({ _id: userId }, { $unset: { deletionRequestedAt: 1 } });

    const result = await runAccountDeletion(db, now);

    expect(result.deleted).toBe(0);
    expect(await db.collection('users').countDocuments({ _id: userId })).toBe(1);
  });
});
