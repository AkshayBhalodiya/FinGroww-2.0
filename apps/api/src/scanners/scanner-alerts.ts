import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Notification, NotificationDocument } from '../database/schemas/notification.schema';
import { ScannerDefinition, ScannerDefinitionDocument } from '../database/schemas/scanner-definition.schema';
import { getNseMarketSession } from '../market-data/nse-market-hours';
import { MessagingService } from '../messaging/messaging.service';
import { ScannersService } from './scanners.service';

const CHECK_MS = 10 * 60_000;
/** 16:00 IST, after the closing price is final. */
const RUN_AFTER_IST_MINUTES = 16 * 60;

export function scannerAlertDue(now: Date, lastDay?: string): boolean {
  const session = getNseMarketSession(now);
  if (session.sessionLabel === 'WEEKEND' || session.sessionLabel === 'HOLIDAY') return false;
  const minutes = (now.getUTCHours() * 60 + now.getUTCMinutes() + 330) % 1440;
  return session.istDate !== lastDay && minutes >= RUN_AFTER_IST_MINUTES;
}

export const newMatches = (previous: string[], current: string[]) => current.filter((s) => !previous.includes(s));

/** Checks saved scanners with alerts on, and tells the user which symbols started matching. */
@Injectable()
export class ScannerAlertScheduler implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ScannerAlertScheduler.name);
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    @InjectModel(ScannerDefinition.name) private readonly definitions: Model<ScannerDefinitionDocument>,
    @InjectModel(Notification.name) private readonly notifications: Model<NotificationDocument>,
    private readonly scanners: ScannersService,
    private readonly messaging: MessagingService,
  ) {}

  onModuleInit(): void {
    this.timer = setInterval(() => void this.runDue(), CHECK_MS);
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async runDue(now = new Date()): Promise<void> {
    if (this.running || !scannerAlertDue(now)) return;
    this.running = true;
    try {
      const day = getNseMarketSession(now).istDate;
      await this.scanners.recordLongTermPicks(day).catch((err: Error) => this.logger.warn(`Long-term picks not recorded: ${err.message}`));
      const due = await this.definitions.find({ alertEnabled: true, lastAlertDay: { $ne: day } });
      if (due.length === 0) return;
      const { rows } = await this.scanners.marketRows();
      for (const scanner of due) {
        const matches = this.scanners.evaluateConditions(rows, scanner.operator, scanner.conditions).map((r) => r.symbol);
        const added = newMatches(scanner.lastMatches, matches);
        // Claimed before sending, so a second server instance cannot send it again.
        const claimed = await this.definitions.updateOne(
          { _id: scanner._id, lastAlertDay: { $ne: day } },
          { $set: { lastAlertDay: day, lastMatches: matches } },
        );
        if (!claimed.modifiedCount || added.length === 0) continue;
        const title = `Screener: ${scanner.name}`;
        const message = `${added.length} new match(es): ${added.slice(0, 10).join(', ')}${added.length > 10 ? '…' : ''}`;
        await this.notifications.create({ userId: scanner.userId, title, message, read: false, category: 'SIGNALS' });
        await this.messaging.notify(String(scanner.userId), title, message, 'SIGNALS');
      }
    } catch (err) {
      this.logger.warn(`Screener alert run failed: ${(err as Error).message}`);
    } finally {
      this.running = false;
    }
  }
}
