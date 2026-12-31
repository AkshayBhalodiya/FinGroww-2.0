import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PaperTradingService } from './paper-trading.service';

const SWEEP_MS = 15_000;

/** Fills waiting limit orders and checks stop-losses and targets on the server every 15 s. SIMULATED orders only. */
@Injectable()
export class PaperExitMonitor implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PaperExitMonitor.name);
  private timer?: NodeJS.Timeout;
  private sweeping = false;

  constructor(private readonly paper: PaperTradingService) {}

  onModuleInit(): void {
    if (process.env.PAPER_EXIT_MONITOR_ENABLED === 'false' || process.env.JEST_WORKER_ID !== undefined) return;
    this.timer = setInterval(() => void this.runOnce(), SWEEP_MS);
    this.timer.unref?.();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async runOnce(): Promise<void> {
    if (this.sweeping) return;
    this.sweeping = true;
    try {
      await this.paper.fillPendingLimitOrders();
      await this.paper.sweepProtectiveExits();
    } catch (err) {
      this.logger.warn(`paper exit sweep failed: ${(err as Error).message}`);
    } finally {
      this.sweeping = false;
    }
  }
}
