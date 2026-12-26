import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PaperAutomationService } from './paper-automation.service';
import { PAPER_AUTOMATION_STORE } from './paper-automation.tokens';
import { PaperAutomationStore } from './paper-automation.store';

const TICK_MS = 60_000;

/**
 * Drives the automation once a minute, only when the service allows it (flag set, not production).
 * Replaces the worker job: the worker cannot reach PaperTradingService (ruling in the Phase 4 ledger).
 */
@Injectable()
export class PaperAutomationScheduler implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PaperAutomationScheduler.name);
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly service: PaperAutomationService,
    @Inject(PAPER_AUTOMATION_STORE) private readonly store: PaperAutomationStore,
  ) {}

  onModuleInit(): void {
    if (!this.service.automationEnabled()) return;
    this.timer = setInterval(() => void this.runOnce(), TICK_MS);
    this.timer.unref?.();
    this.logger.log('paper automation scheduler started (SIMULATED orders only)');
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async runOnce(now: Date = new Date()): Promise<void> {
    for (const s of await this.store.listEnabledSettings()) {
      try {
        await this.service.tick(now, s.userId, s.accountId);
      } catch (err) {
        this.logger.warn(`tick failed for account ${s.accountId}: ${(err as Error).message}`);
      }
    }
  }
}
