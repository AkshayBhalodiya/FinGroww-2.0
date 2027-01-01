import { Injectable, Logger, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { CandleInterval } from '@atp/types';
import { DeskRefusal, DeskRefusalDocument } from '../database/schemas/desk-refusal.schema';
import { OptionsService } from '../options/options.service';
import { istDay, ReplayedRejection, replayIntraday } from './rejection-replay';

const JUDGE_MS = 10 * 60_000;
/** 15:30 IST, in minutes after midnight. */
const CLOSE_MINUTE = 15 * 60 + 30;

export interface Refusal {
  desk: 'ZTH' | 'COMEBACK';
  symbol: string;
  gate: string;
  reason: string;
  entry: number;
  stop: number;
  target: number;
}

const closedFor = (refusedAt: Date, now: Date) => {
  const ist = new Date(now.getTime() + 5.5 * 3_600_000);
  return istDay(refusedAt) < istDay(now) || ist.getUTCHours() * 60 + ist.getUTCMinutes() >= CLOSE_MINUTE;
};

/** Notes what the index desks turned down and, after the close, what the price then did. */
@Injectable()
export class DeskRefusalsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(DeskRefusalsService.name);
  private timer?: NodeJS.Timeout;

  constructor(
    @InjectModel(DeskRefusal.name) private readonly model: Model<DeskRefusalDocument>,
    @Optional() private readonly options?: OptionsService,
  ) {}

  onModuleInit(): void {
    if (process.env.JEST_WORKER_ID !== undefined) return;
    this.timer = setInterval(() => void this.judge().catch((err: Error) => this.logger.warn(`desk refusals not judged: ${err.message}`)), JUDGE_MS);
    this.timer.unref?.();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /** Never throws: a note that cannot be written must not stop the desk. */
  async record(account: { _id: Types.ObjectId; userId: Types.ObjectId }, refusal: Refusal, now = new Date()): Promise<void> {
    const key = `${account._id.toString()}|${refusal.desk}|${refusal.symbol}|${istDay(now)}`;
    await this.model
      .updateOne({ key }, { $setOnInsert: { key, userId: account.userId, ...refusal, refusedAt: now } }, { upsert: true })
      .catch((err: Error) => this.logger.warn(`desk refusal not saved: ${err.message}`));
  }

  /** The source serves only the latest session's option prices, so this runs soon after each close. */
  async judge(now = new Date()): Promise<void> {
    const open = await this.model.find({ verdict: null, refusedAt: { $gte: new Date(now.getTime() - 5 * 86_400_000) } });
    for (const row of open) {
      if (!closedFor(row.refusedAt, now)) continue;
      const chart = await this.options?.getContractChart(row.symbol, CandleInterval.M1).catch(() => null);
      const bars = (chart?.candles ?? []).map((c) => ({ time: new Date(c.openTime), open: c.open, high: c.high, low: c.low, close: c.close }));
      const { verdict, r, exit, exitAt } = replayIntraday({ direction: 'BUY', entry: row.entry, stop: row.stop, target: row.target, rejectedAt: row.refusedAt }, bars);
      if (verdict === 'NO_DATA') continue;
      await this.model.updateOne({ _id: row._id }, { $set: { verdict, r, exit, exitAt } });
    }
  }

  async rows(userId: string, since: Date, now = new Date()): Promise<ReplayedRejection[]> {
    const stored = await this.model.find({ userId: new Types.ObjectId(userId), refusedAt: { $gte: since } }).sort({ refusedAt: -1 }).limit(500);
    return stored.map((row) => ({
      symbol: row.symbol,
      service: row.desk,
      gate: row.gate,
      reason: row.reason,
      direction: 'BUY' as const,
      entry: row.entry,
      stop: row.stop,
      target: row.target,
      rejectedAt: row.refusedAt,
      verdict: row.verdict ?? (istDay(row.refusedAt) === istDay(now) ? 'PENDING' : 'NO_DATA'),
      r: row.r ?? 0,
      exit: row.exit ?? null,
      exitAt: row.exitAt ?? null,
    }));
  }
}
