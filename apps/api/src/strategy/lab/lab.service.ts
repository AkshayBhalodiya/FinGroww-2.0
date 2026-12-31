import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit, Optional, ServiceUnavailableException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { LabSignalDto, LabStrategyResultDto, StrategyLabDto } from '@atp/types';
import { Notification, NotificationDocument } from '../../database/schemas/notification.schema';
import { UserChannel, UserChannelDocument } from '../../database/schemas/user-channel.schema';
import { MessagingService } from '../../messaging/messaging.service';
import { StrategyLabReport, StrategyLabReportDocument } from '../../database/schemas/strategy-lab-report.schema';
import { FNO_UNIVERSE } from '../../market-overview/fno-universe';
import { MARKET_DATA_PROVIDER, MarketDataProvider } from '../../market-data/market-data.provider';
import { getNseMarketSession } from '../../market-data/nse-market-hours';
import { OhlcvBar } from '../indicators';
import { judge, LabTrade, simulate } from './engine';
import { SHORT_TREND_SMA_DAYS } from '../../paper-trading/auto-trade-rules';
import { closedBars, istDate, lastSessionClose, latestSignal, marketFilter, ruleExitDue } from './live';
import { beatsNifty, byYear, simulatePortfolio } from './portfolio';
import { labNews } from './news';
import { indexRegimes, replayScanner, SCANNER_ROW } from './scanner-replay';
import { BreakoutStrategyService } from '../breakout-strategy.service';
import { LAB_STRATEGIES } from './strategies';

const DAY_MS = 86_400_000;
const CHECK_MS = 15 * 60_000;
const DAILY_HISTORY_DAYS = 2370; // about 6.5 years
const INTRADAY_HISTORY_DAYS = 59; // the free feed keeps 60 days of 15-minute bars
const DAILY_SPLIT = Date.UTC(2024, 0, 1);
/** A report older than this has no signal worth trading (covers a long weekend). */
const SIGNAL_MAX_AGE_MS = 4 * DAY_MS;
const BATCH = 6;
/** Lets the server finish starting before a catch-up run. */
const STARTUP_DELAY_MS = 60_000;

/** Backtests the lab strategies on real history, and offers today's signals from the ones that pass. */
@Injectable()
export class StrategyLabService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(StrategyLabService.name);
  private timer?: NodeJS.Timeout;
  private startup?: NodeJS.Timeout;
  private running = false;
  private lastError?: string;
  private readonly exitBars = new Map<string, { day: string; bars: OhlcvBar[] }>();

  constructor(
    @InjectModel(StrategyLabReport.name) private readonly reports: Model<StrategyLabReportDocument>,
    @Inject(MARKET_DATA_PROVIDER) private readonly marketData: MarketDataProvider,
    @Optional() @InjectModel(Notification.name) private readonly notifications?: Model<NotificationDocument>,
    @Optional() @InjectModel(UserChannel.name) private readonly channels?: Model<UserChannelDocument>,
    @Optional() private readonly messaging?: MessagingService,
    @Optional() private readonly scanner?: BreakoutStrategyService,
  ) {}

  onModuleInit(): void {
    this.timer = setInterval(() => void this.runDue(), CHECK_MS);
    this.startup = setTimeout(() => void this.runDue(), STARTUP_DELAY_MS);
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
    if (this.startup) clearTimeout(this.startup);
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

  /** Runs when the report is older than the last finished session: on schedule, or after downtime. */
  async runDue(now = new Date()): Promise<void> {
    if (this.running) return;
    const close = lastSessionClose(now, (time) => !['WEEKEND', 'HOLIDAY'].includes(getNseMarketSession(time).sessionLabel));
    if (!close) return;
    const doc = await this.reports.findOne({ key: 'latest' });
    if (doc && doc.ranAt >= close) return;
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
      const shortTrend = marketFilter(index, SHORT_TREND_SMA_DAYS);
      const trades = new Map<string, LabTrade[]>(LAB_STRATEGIES.map((s) => [s.id, []]));
      const signals: LabSignalDto[] = [];
      const regimes = indexRegimes(index);
      if (this.scanner) trades.set(SCANNER_ROW.id, []);
      const lastIndexDay = latestSignalDay(index);
      let symbols = 0;
      /** Daily closes by symbol and day, to value open positions in the portfolio replay. */
      const closes = new Map<string, Map<string, number>>();

      for (let i = 0; i < FNO_UNIVERSE.length; i += BATCH) {
        await Promise.all(
          FNO_UNIVERSE.slice(i, i + BATCH).map(async ({ symbol }) => {
            const [daily, intraday] = await Promise.all([
              this.load(symbol, '1d', DAILY_HISTORY_DAYS, now),
              this.load(symbol, '15m', INTRADAY_HISTORY_DAYS, now),
            ]);
            if (daily.length === 0) return;
            symbols += 1;
            closes.set(symbol, new Map(daily.map((b) => [istDate(Date.parse(b.openTime)), b.close])));
            // The replay is CPU work: let API requests in between symbols.
            await new Promise((resolve) => setImmediate(resolve));
            if (this.scanner) trades.get(SCANNER_ROW.id)!.push(...replayScanner(this.scanner, daily, symbol, regimes, (t) => allow(t) && shortTrend(t)));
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

      const rows = [...LAB_STRATEGIES, ...(this.scanner ? [{ ...SCANNER_ROW, interval: '1d' as const }] : [])];
      const results: LabStrategyResultDto[] = rows.map((strategy) => {
        const all = trades.get(strategy.id)!;
        const times = all.map((t) => t.entryTime).sort((a, b) => a - b);
        const split = strategy.interval === '1d' ? DAILY_SPLIT : (times[Math.floor(times.length / 2)] ?? now.getTime());
        const verdict = judge(all, split);
        const isDaily = strategy.interval === '1d';
        // The intraday history is too short for a portfolio replay to mean anything.
        const portfolio = isDaily
          ? simulatePortfolio(all, (symbol, day) => closes.get(symbol)?.get(day), index)
          : null;
        if (isDaily && !beatsNifty(portfolio)) {
          verdict.passed = false;
          verdict.reasons.push('Did not beat simply holding NIFTY with the same money');
        }
        return {
          id: strategy.id,
          name: strategy.name,
          horizon: strategy.horizon,
          rules: strategy.rules,
          splitDate: new Date(split).toISOString().slice(0, 10),
          // Only daily strategies are wired to auto-trade.
          // The scanner row is a report card: auto-trade takes its setups from the trade desk, not from here.
          tradable: verdict.passed && isDaily && strategy.id !== SCANNER_ROW.id,
          ...verdict,
          years: byYear(all),
          portfolio,
        };
      });
      const tradable = new Set(results.filter((r) => r.tradable).map((r) => r.id));
      const current = signals.filter((s) => tradable.has(s.strategyId));
      const previous = await this.reports.findOne({ key: 'latest' });
      await this.reports.updateOne(
        { key: 'latest' },
        { $set: { ranAt: now, symbols, results, signals: current } },
        { upsert: true },
      );
      if (previous) await this.announce(labNews(previous, { results, signals: current }));
    } catch (err) {
      this.lastError = (err as Error).message;
      this.logger.warn(`Strategy lab run failed: ${this.lastError}`);
      throw err;
    } finally {
      this.running = false;
    }
  }

  /** Tells everyone who has set up alerts, in the app and on their channels. */
  private async announce(news: Array<{ title: string; message: string }>): Promise<void> {
    if (news.length === 0 || !this.channels) return;
    try {
      const listeners = await this.channels.find({}, { userId: 1 });
      for (const { userId } of listeners) {
        for (const item of news) {
          await this.notifications?.create({ userId, ...item, read: false, category: 'SIGNALS' });
          await this.messaging?.notify(String(userId), item.title, item.message, 'SIGNALS');
        }
      }
    } catch (err) {
      this.logger.warn(`Strategy lab alerts failed: ${(err as Error).message}`);
    }
  }

  /** Recent signals from passed strategies, for auto-trade. */
  async tradableSignals(now = new Date()): Promise<LabSignalDto[]> {
    const doc = await this.reports.findOne({ key: 'latest' });
    if (!doc || now.getTime() - doc.ranAt.getTime() > SIGNAL_MAX_AGE_MS) return [];
    // Checked again here so a report saved under older rules cannot keep trading.
    const allowed = new Set(doc.results.filter((r) => r.tradable && beatsNifty(r.portfolio)).map((r) => r.id));
    return doc.signals.filter((s) => allowed.has(s.strategyId));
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
