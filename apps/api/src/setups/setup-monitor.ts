import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { getNseMarketSession } from '../market-data/nse-market-hours';
import { SetupsService } from './setups.service';

const CHECK_MS = 2 * 60_000;
/** Outside market hours prices do not move; an hourly pass still applies expiry and catches up after downtime. */
const CLOSED_CHECK_MS = 60 * 60_000;

/** Follows published setups on the server so failed ones are moved out without anyone opening the app. */
@Injectable()
export class SetupMonitor implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(SetupMonitor.name);
  private timer?: NodeJS.Timeout;
  private running = false;
  private lastRun = 0;

  constructor(private readonly setups: SetupsService) {}

  onModuleInit(): void {
    if (process.env.SETUP_MONITOR_ENABLED === 'false' || process.env.JEST_WORKER_ID !== undefined) return;
    this.timer = setInterval(() => void this.runOnce(), CHECK_MS);
    this.timer.unref?.();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async runOnce(now = new Date()): Promise<void> {
    if (this.running) return;
    const session = getNseMarketSession(now);
    if (!session.open && now.getTime() - this.lastRun < CLOSED_CHECK_MS) return;
    this.running = true;
    try {
      await this.setups.monitorSetups(now);
      this.lastRun = now.getTime();
    } catch (err) {
      this.logger.warn(`setup monitor failed: ${(err as Error).message}`);
    } finally {
      this.running = false;
    }
  }
}
