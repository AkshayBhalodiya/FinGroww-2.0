import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { Connection } from 'mongoose';
import { runAccountDeletion } from './account-deletion.job';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Runs the deletion job once a day inside the API process. The job is idempotent, so a missed or repeated
 * run only changes when a deletion happens, never whether it does.
 */
@Injectable()
export class AccountDeletionScheduler implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('AccountDeletion');
  private timer?: NodeJS.Timeout;

  constructor(@InjectConnection() private readonly connection: Connection) {}

  onModuleInit(): void {
    if (process.env.ACCOUNT_DELETION_ENABLED === 'false') return;
    this.timer = setInterval(() => void this.runOnce(), DAY_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async runOnce(): Promise<void> {
    try {
      const db = this.connection.db;
      if (!db) return;
      const result = await runAccountDeletion(db);
      this.logger.log(`account deletion run: ${JSON.stringify(result)}`);
    } catch (err) {
      this.logger.error(`account deletion run failed: ${(err as Error).message}`);
    }
  }
}
