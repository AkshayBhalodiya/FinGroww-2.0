import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { MarketHoliday } from '../database/schemas/market-holiday.schema';
import { setStoredHolidays } from './nse-market-hours';

const REFRESH_MS = 5 * 60_000;

/** Keeps the market calendar in step with the holidays stored in the database. */
@Injectable()
export class HolidaySync implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(HolidaySync.name);
  private timer?: NodeJS.Timeout;

  constructor(@InjectModel(MarketHoliday.name) private readonly holidays: Model<MarketHoliday>) {}

  onModuleInit(): void {
    if (process.env.JEST_WORKER_ID !== undefined) return;
    void this.refresh();
    this.timer = setInterval(() => void this.refresh(), REFRESH_MS);
    this.timer.unref?.();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async refresh(): Promise<void> {
    try {
      const docs = await this.holidays.find({}, { date: 1 }).lean();
      setStoredHolidays(docs.map((d) => d.date));
    } catch (err) {
      // The built-in list still applies.
      this.logger.warn(`holiday refresh failed: ${(err as Error).message}`);
    }
  }
}
