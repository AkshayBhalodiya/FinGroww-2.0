import path from 'node:path';
import dotenv from 'dotenv';
import { Queue, Worker } from 'bullmq';
import { MongoClient } from 'mongodb';
import { isMarketOpen } from './market-hours';
import { isSourceAllowed, refreshAllPortfolios } from './portfolio-refresh';
import { runAccountDeletion } from './account-deletion';

// Monorepo root .env first (same file the API reads), then a local .env override.
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
dotenv.config();

const connection = {
  host: process.env.REDIS_HOST ?? 'localhost',
  port: parseInt(process.env.REDIS_PORT ?? '6379', 10),
  password: process.env.REDIS_PASSWORD || undefined,
};

const REFRESH_QUEUE = 'portfolio-refresh';
const REFRESH_EVERY_MS = parseInt(process.env.PORTFOLIO_REFRESH_INTERVAL_MS ?? `${15 * 60 * 1000}`, 10);

const systemWorker = new Worker(
  'system-heartbeat',
  async (job) => {
    console.log(`[worker] processed job ${job.id} (${job.name})`);
    return { ok: true, processedAt: new Date().toISOString() };
  },
  { connection },
);
systemWorker.on('failed', (job, err) => console.error(`[worker] job ${job?.id} failed:`, err.message));

async function start(): Promise<void> {
  const mongoUri = process.env.MONGODB_URI;
  if (!mongoUri) {
    console.warn('[worker] MONGODB_URI not set; portfolio-refresh disabled');
    return;
  }
  const mongo = new MongoClient(mongoUri, { serverSelectionTimeoutMS: 5000 });
  await mongo.connect();
  const db = mongo.db();

  const refreshWorker = new Worker(
    REFRESH_QUEUE,
    async (job) => {
      if (!isSourceAllowed()) return { skipped: 'no licensed market-data provider configured' };
      if (!job.data?.force && !isMarketOpen()) return { skipped: 'market closed' };
      const result = await refreshAllPortfolios(db);
      console.log(`[worker] portfolio-refresh`, result);
      return result;
    },
    { connection, concurrency: 1 },
  );
  refreshWorker.on('failed', (job, err) => console.error(`[worker] portfolio-refresh ${job?.id} failed:`, err.message));

  const queue = new Queue(REFRESH_QUEUE, { connection });
  await queue.upsertJobScheduler('portfolio-refresh-schedule', { every: REFRESH_EVERY_MS }, { name: 'refresh-all' });
  console.log(`[worker] portfolio-refresh scheduled every ${REFRESH_EVERY_MS / 1000}s (market hours only)`);

  // Phase 3 D4: hard-delete accounts whose 14-day grace period has ended. Runs daily.
  const DELETION_QUEUE = 'account-deletion';
  const deletionWorker = new Worker(
    DELETION_QUEUE,
    async () => {
      const result = await runAccountDeletion(db);
      console.log('[worker] account-deletion', result);
      return result;
    },
    { connection, concurrency: 1 },
  );
  deletionWorker.on('failed', (job, err) => console.error(`[worker] account-deletion ${job?.id} failed:`, err.message));
  const deletionQueue = new Queue(DELETION_QUEUE, { connection });
  await deletionQueue.upsertJobScheduler('account-deletion-schedule', { every: 24 * 60 * 60 * 1000 }, { name: 'hard-delete-due' });
  console.log('[worker] account-deletion scheduled daily');

  const shutdown = async () => {
    await Promise.allSettled([refreshWorker.close(), deletionWorker.close(), systemWorker.close(), queue.close(), deletionQueue.close(), mongo.close()]);
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

console.log('[worker] BullMQ worker initialized for queue: system-heartbeat');
start().catch((err) => {
  console.error('[worker] failed to start portfolio-refresh:', (err as Error).message);
});
