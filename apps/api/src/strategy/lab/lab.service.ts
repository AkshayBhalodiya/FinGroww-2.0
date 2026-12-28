import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit, ServiceUnavailableException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { LabSignalDto, StrategyLabDto } from '@atp/types';
import { StrategyLabReport, StrategyLabReportDocument } from '../../database/schemas/strategy-lab-report.schema';
import { FNO_UNIVERSE } from '../../market-overview/fno-universe';
import { MARKET_DATA_PROVIDER, MarketDataProvider } from '../../market-data/market-data.provider';
import { getNseMarketSession } from '../../market-data/nse-market-hours';
import { OhlcvBar } from '../indicators';
import { judge, LabTrade, simulate } from './engine';
import { closedBars, latestSignal, marketFilter, ruleExitDue } from './live';
import { LAB_STRATEGIES } from './strategies';

const DAY_MS = 86_400_000;
const CHECK_MS = 15 * 60_000;
const DAILY_HISTORY_DAYS = 2370; // about 6.5 years
const INTRADAY_HISTORY_DAYS = 59; // the free feed keeps 60 days of 15-minute bars
const DAILY_SPLIT = Date.UTC(2024, 0, 1);
/** A report older than this has no signal worth trading (covers a long weekend). */
const SIGNAL_MAX_AGE_MS = 4 * DAY_MS;
const BATCH = 6;

/** Backtests the lab strategies on real history, and offers today's signals from the ones that pass. */
@Injectable()
export class StrategyLabService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(StrategyLabService.name);
  private timer?: NodeJS.Timeout;
  private running = false;
  private lastError?: string;
  private readonly exitBars = new Map<string, { day: string; bars: OhlcvBar[] }>();

  constructor(
    @InjectModel(StrategyLabReport.name) private readonly reports: Model<StrategyLabReportDocument>,
    @Inject(MARKET_DATA_PROVIDER) private readonly marketData: MarketDataProvider,
  ) {}

  onModuleInit(): void {
    this.timer = setInterval(() => void this.runDue(), CHECK_MS);
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async report(): Promise<StrategyLabDto> {
    const doc = await this.reports.findOne({ key: 'latest' });
    return {
      running: this.running,
      error: this.lastError,
      ranAt: doc?.ranAt.toISOString(),
      symbols: doc?.symbols ?? 0,
      results: doc?.results ?? [],
      signals: doc?.signals ?? [],
    };
  }

  /** Starts a run in the background; it takes a few minutes. */
  async start(): Promise<StrategyLabDto> {
    if (!this.running) void this.run().catch(() => undefined);
    return this.report();
  }

  /** Once per trading day, after 16:00 IST. */
  async runDue(now = new Date()): Promise<void> {
    const session = getNseMarketSession(now);
    if (session.sessionLabel === 'WEEKEND' || session.sessionLabel === 'HOLIDAY') return;
    const minutes = (now.getUTCHours() * 60 + now.getUTCMinutes() + 330) % 1440;
    if (this.running || minutes < 16 * 60) return;
    const doc = await this.reports.findOne({ key: 'latest' });
    if (doc && getNseMarketSession(doc.ranAt).istDate === session.istDate && doc.ranAt.getUTCHours() * 60 + doc.ranAt.getUTCMinutes() + 330 >= 16 * 60) return;
    await this.run(now).catch(() => undefined);
  }

  async run(now = new Date()): Promise<void> {
    if (this.running) return;
    this.running = true;
    this.lastError = undefined;
    try {
      const index = await this.load('NIFTY', '1d', DAILY_HISTORY_DAYS + 320, now);
      if (index.length < 200) throw new ServiceUnavailableException('NIFTY history is unavailable');
      const allow = marketFilter(index);
      const trades = new Map<string, LabTrade[]>(LAB_STRATEGIES.map((s) => [s.id, []]));
      const signals: LabSignalDto[] = [];
      const lastIndexDay = latestSignalDay(index);
      let symbols = 0;

      for (let i = 0; i < FNO_UNIVERSE.length; i += BATCH) {
        await Promise.all(
          FNO_UNIVERSE.slice(i, i + BATCH).map(async ({ symbol }) => {
            const [daily, intraday] = await Promise.all([
              this.load(symbol, '1d', DAILY_HISTORY_DAYS, now),
              this.load(symbol, '15m', INTRADAY_HISTORY_DAYS, now),
            ]);
            if (daily.length === 0) return;
            symbols += 1;
            for (const strategy of LAB_STRATEGIES) {
              const isDaily = strategy.interval === '1d';
              const bars = isDaily ? daily : intraday;
              trades.get(strategy.id)!.push(...simulate(strategy, bars, symbol, isDaily ? allow : undefined));
              if (!isDaily) continue;
              const signal = latestSignal(strategy, bars);
              if (signal && signal.barDate === lastIndexDay && allow(now.getTime() + DAY_MS)) {
                signals.push({ strategyId: strategy.id, strategyName: strategy.name, symbol, ...signal });
              }
            }
          }),
        );
        // Let API requests through between batches: the replay is CPU work.
        await new Promise((resolve) => setImmediate(resolve));
      }

      // Half the universe missing means the feed is down, and a verdict from it would be misleading.
      if (symbols < FNO_UNIVERSE.length / 2) {
        throw new ServiceUnavailableException(`Only ${symbols} of ${FNO_UNIVERSE.length} symbols returned history`);
      }

      const results = LAB_STRATEGIES.map((strategy) => {
        const all = trades.get(strategy.id)!;
        const times = all.map((t) => t.entryTime).sort((a, b) => a - b);
        const split = strategy.interval === '1d' ? DAILY_SPLIT : (times[Math.floor(times.length / 2)] ?? now.getTime());
        const verdict = judge(all, split);
        return {
          id: strategy.id,
          name: strategy.name,
          horizon: strategy.horizon,
          rules: strategy.rules,
          splitDate: new Date(split).toISOString().slice(0, 10),
          // Only daily strategies are wired to auto-trade.
          tradable: verdict.passed && strategy.interval === '1d',
          ...verdict,
        };
      });
      const tradable = new Set(results.filter((r) => r.tradable).map((r) => r.id));
      await this.reports.updateOne(
        { key: 'latest' },
        { $set: { ranAt: now, symbols, results, signals: signals.filter((s) => tradable.has(s.strategyId)) } },
        { upsert: true },
      );
    } catch (err) {
      this.lastError = (err as Error).message;
      this.logger.warn(`Strategy lab run failed: ${this.lastError}`);
      throw err;
    } finally {
      this.running = false;
    }
  }

  /** Recent signals from passed strategies, for auto-trade. */
  async tradableSignals(now = new Date()): Promise<LabSignalDto[]> {
    const doc = await this.reports.findOne({ key: 'latest' });
    return doc && now.getTime() - doc.ranAt.getTime() <= SIGNAL_MAX_AGE_MS ? doc.signals : [];
  }

  /** Whether the strategy's own rule says to sell a position now. */
  async exitDue(strategyId: string, symbol: string, enteredAt: Date, now = new Date()): Promise<boolean> {
    const strategy = LAB_STRATEGIES.find((s) => s.id === strategyId);
    if (!strategy) return false;
    const day = getNseMarketSession(now).istDate;
    let cached = this.exitBars.get(symbol);
    if (!cached || cached.day !== day) {
      const bars = await this.load(symbol, '1d', 800, now);
      if (bars.length === 0) return false;
      cached = { day, bars };
      this.exitBars.set(symbol, cached);
    }
    return ruleExitDue(strategy, cached.bars, enteredAt);
  }

  private async load(symbol: string, interval: '15m' | '1d', days: number, now: Date): Promise<OhlcvBar[]> {
    const candles = await this.marketData.getCandles(symbol, interval, new Date(now.getTime() - days * DAY_MS), now).catch(() => null);
    return candles ? closedBars(candles, interval, now) : [];
  }
}

function latestSignalDay(index: OhlcvBar[]): string {
  return new Date(Date.parse(index[index.length - 1].openTime) + 330 * 60_000).toISOString().slice(0, 10);
}
