import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { BriefingDto, paperDay } from '@atp/types';
import { AlertsService } from '../alerts/alerts.service';
import { UserChannel, UserChannelDocument } from '../database/schemas/user-channel.schema';
import { computeMood } from '../home/home.service';
import { getNseMarketSession } from '../market-data/nse-market-hours';
import { MarketOverviewService } from '../market-overview/market-overview.service';
import { PaperTradingService } from '../paper-trading/paper-trading.service';
import { SetupsService } from '../setups/setups.service';
import { briefingDue, eveningReportDue, formatBriefing, formatDayReport } from './messaging.rules';
import { MessagingService } from './messaging.service';

const CHECK_MS = 5 * 60_000;

/** Sends the morning summary and the evening paper trading report, each once per trading day, to linked channels. */
@Injectable()
export class BriefingService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(BriefingService.name);
  private timer?: NodeJS.Timeout;

  constructor(
    @InjectModel(UserChannel.name) private readonly channels: Model<UserChannelDocument>,
    private readonly market: MarketOverviewService,
    private readonly setups: SetupsService,
    private readonly paper: PaperTradingService,
    private readonly alerts: AlertsService,
    private readonly messaging: MessagingService,
  ) {}

  onModuleInit(): void {
    this.timer = setInterval(() => {
      void this.sendDue();
      void this.sendEveningDue();
    }, CHECK_MS);
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async build(userId: string): Promise<BriefingDto> {
    const [overview, setups, accounts, alerts, advanced] = await Promise.all([
      this.market.getOverview().catch(() => null),
      this.setups.list({}, userId),
      this.paper.listAccounts(userId),
      this.alerts.listAlerts(userId),
      this.alerts.listAdvancedAlerts(userId),
    ]);
    const positions = (await Promise.all(accounts.map((a) => this.paper.listPositions(userId, a.id)))).flat();
    const { mood, reason } = computeMood(overview);
    return {
      date: getNseMarketSession().istDate,
      mood,
      moodReason: reason,
      // Seeded sample setups carry made-up levels, so only scanner output is reported.
      setups: setups
        .filter((s) => s.source === 'LIVE_STRATEGY_SCANNER')
        .slice(0, 3)
        .map((s) => ({ symbol: s.symbol, direction: s.direction, score: s.score, entryMin: s.entryZone.min, entryMax: s.entryZone.max, stopLoss: s.stopLoss })),
      positions: positions.filter((p) => p.quantity > 0).map((p) => ({ symbol: p.symbol, quantity: p.quantity, averagePrice: p.averagePrice })),
      activeAlerts: [...alerts, ...advanced].filter((a) => a.isActive).length,
    };
  }

  /** Only to people whose paper account did something that day; it follows the same on/off setting. */
  async sendEveningDue(now = new Date()): Promise<void> {
    try {
      if (!eveningReportDue(now)) return;
      const day = getNseMarketSession(now).istDate;
      const due = await this.channels.find({
        morningBriefing: true,
        lastReportDay: { $ne: day },
        $or: [{ telegramChatId: { $exists: true } }, { 'pushTokens.0': { $exists: true } }],
      });
      for (const channel of due) {
        const claimed = await this.channels.updateOne({ _id: channel._id, lastReportDay: { $ne: day } }, { $set: { lastReportDay: day } });
        if (!claimed.modifiedCount) continue;
        const userId = String(channel.userId);
        try {
          const summary = paperDay(await this.paper.listOrders(userId), day);
          if (summary.bought.length === 0 && summary.sold.length === 0) continue;
          await this.messaging.notify(userId, 'Paper trading today', formatDayReport(summary));
        } catch (err) {
          this.logger.warn(`Evening report failed: ${(err as Error).message}`);
        }
      }
    } catch (err) {
      this.logger.warn(`Evening report run failed: ${(err as Error).message}`);
    }
  }

  async sendDue(now = new Date()): Promise<void> {
    try {
      if (!briefingDue(now)) return;
      const day = getNseMarketSession(now).istDate;
      const due = await this.channels.find({
        morningBriefing: true,
        lastBriefingDay: { $ne: day },
        $or: [{ telegramChatId: { $exists: true } }, { 'pushTokens.0': { $exists: true } }],
      });
      for (const channel of due) {
        // Claimed before sending, so a second server instance cannot send it again.
        const claimed = await this.channels.updateOne({ _id: channel._id, lastBriefingDay: { $ne: day } }, { $set: { lastBriefingDay: day } });
        if (!claimed.modifiedCount) continue;
        const userId = String(channel.userId);
        try {
          await this.messaging.notify(userId, 'Morning summary', formatBriefing(await this.build(userId)));
        } catch (err) {
          this.logger.warn(`Briefing failed: ${(err as Error).message}`);
        }
      }
    } catch (err) {
      this.logger.warn(`Briefing run failed: ${(err as Error).message}`);
    }
  }
}
