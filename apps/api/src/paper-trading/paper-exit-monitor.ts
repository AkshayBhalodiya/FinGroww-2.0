import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PaperTradingService } from './paper-trading.service';

const SWEEP_MS = 15_000;
const AUTO_TRADE_MS = 180_000;

/**
 * Fills waiting limit orders and checks stop-losses and targets every 15 s, and runs server auto-trade every 3 min.
 * SIMULATED orders only.
 */
@Injectable()
export class PaperExitMonitor implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PaperExitMonitor.name);
  private timer?: NodeJS.Timeout;
  private sweeping = false;
  private autoTimer?: NodeJS.Timeout;
  private buying = false;

  constructor(private readonly paper: PaperTradingService) {}

  onModuleInit(): void {
    if (process.env.PAPER_EXIT_MONITOR_ENABLED === 'false' || process.env.JEST_WORKER_ID !== undefined) return;
    this.timer = setInterval(() => void this.runOnce(), SWEEP_MS);
    this.timer.unref?.();
    this.autoTimer = setInterval(() => void this.runAutoTrades(), AUTO_TRADE_MS);
    this.autoTimer.unref?.();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
    if (this.autoTimer) clearInterval(this.autoTimer);
  }

  async runAutoTrades(): Promise<void> {
    if (this.buying) return;
    this.buying = true;
    try {
      await this.paper.sweepAutoTrades();
      await this.paper.sweepIndexDesk();
      await this.paper.sweepComeBackDesk();
    } catch (err) {
      this.logger.warn(`server auto-trade failed: ${(err as Error).message}`);
    } finally {
      this.buying = false;
    }
  }

  async runOnce(): Promise<void> {
    if (this.sweeping) return;
    this.sweeping = true;
    try {
      await this.paper.fillPendingLimitOrders();
      await this.paper.fillWaitingEntries();
      await this.paper.sweepProtectiveExits();
    } catch (err) {
      this.logger.warn(`paper exit sweep failed: ${(err as Error).message}`);
    } finally {
      this.sweeping = false;
    }
  }
}
