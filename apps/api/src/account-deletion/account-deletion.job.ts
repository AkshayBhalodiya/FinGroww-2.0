import type { Connection, Types } from 'mongoose';

type Db = NonNullable<Connection['db']>;

/** Grace period between a deletion request and the hard delete (Phase 3 D4). */
export const DELETION_GRACE_DAYS = 14;
const DAY_MS = 86_400_000;

/**
 * Collections whose rows belong to a user through `userId`. paperOrders also carries accountId and is
 * handled with the ledger below. Audit logs are kept on purpose: they are the record that a deletion happened.
 */
export const USER_SCOPED_COLLECTIONS = [
  'pushSubscriptions',
  'academy_progress',
  'alertRules',
  'appliedSetups',
  'assistantConversations',
  'authSessions',
  'backtestJobs',
  'brokerConnections',
  'brokerOrders',
  'developerApiKeys',
  'journalEntries',
  'mf_holdings',
  'notifications',
  'paperAccounts',
  'paperOrders',
  'portfolios',
  'replaySessions',
  'riskProfiles',
  'scannerDefinitions',
  'scannerRuns',
  'subscriptions',
  'tradeEvents',
  'trades',
  'userGoals',
  'userPreferences',
  'userSetupPreferences',
  'watchlists',
] as const;

type UserId = Types.ObjectId;

async function cascadeDelete(db: Db, userId: UserId, now: Date): Promise<boolean> {
  const accounts = await db.collection('paperAccounts').find({ userId }, { projection: { _id: 1 } }).toArray();
  const accountIds = accounts.map((a) => a._id);
  if (accountIds.length > 0) {
    await db.collection('paperLedgerEntries').deleteMany({ accountId: { $in: accountIds } });
    await db.collection('paperOrders').deleteMany({ accountId: { $in: accountIds } });
  }
  for (const collection of USER_SCOPED_COLLECTIONS) {
    await db.collection(collection).deleteMany({ userId });
  }
  const removed = await db.collection('users').deleteOne({ _id: userId });
  if (removed.deletedCount !== 1) return false;
  // No email, name or other personal data in the audit record. Written only by the call that removed the user,
  // so two API instances running the job cannot both record it.
  await db.collection('auditLogs').insertOne({
    action: 'ACCOUNT_HARD_DELETED',
    targetType: 'User',
    targetId: userId.toString(),
    createdAt: now,
  });
  return true;
}

/**
 * Hard-deletes users whose deletion request is older than DELETION_GRACE_DAYS.
 * Each user is re-checked just before deletion, so a login that cleared the request in the meantime is kept.
 */
export async function runAccountDeletion(db: Db, now: Date = new Date()): Promise<{ deleted: number; skipped: number }> {
  const cutoff = new Date(now.getTime() - DELETION_GRACE_DAYS * DAY_MS);
  const users = db.collection('users');
  const due = await users.find({ deletionRequestedAt: { $lte: cutoff } }, { projection: { _id: 1 } }).toArray();

  let deleted = 0;
  let skipped = 0;
  for (const { _id } of due) {
    const stillDue = await users.findOne({ _id, deletionRequestedAt: { $lte: cutoff } }, { projection: { _id: 1 } });
    if (!stillDue || !(await cascadeDelete(db, _id as UserId, now))) {
      skipped += 1;
      continue;
    }
    deleted += 1;
  }
  return { deleted, skipped };
}
