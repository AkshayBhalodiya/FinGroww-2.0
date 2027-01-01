import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import type { LiveCheckDto, LiveOrderCheckDto, LiveSafetySettingsDto, LiveStatusDto } from '@atp/types';
import { BrokerConnection, BrokerConnectionDocument } from '../database/schemas/broker-connection.schema';
import { BrokerOrder, BrokerOrderDocument } from '../database/schemas/broker-order.schema';
import { LiveSafety, LiveSafetyDocument } from '../database/schemas/live-safety.schema';
import { MARKET_DATA_PROVIDER, MarketDataProvider } from '../market-data/market-data.provider';
import { UpstoxService } from '../upstox/upstox.service';

const DEFAULTS: LiveSafetySettingsDto = { killSwitch: false, maxOrderValue: 100000, maxOrdersPerDay: 10, dailyLossLimit: 5000 };

const rupees = (n: number) => `₹${n.toLocaleString('en-IN')}`;

/** Midnight IST of the day `now` falls on. */
const istDayStart = (now: Date) => {
  const offset = 5.5 * 3_600_000;
  return new Date(Math.floor((now.getTime() + offset) / 86_400_000) * 86_400_000 - offset);
};

@Injectable()
export class LiveSafetyService {
  constructor(
    @InjectModel(LiveSafety.name) private readonly safetyModel: Model<LiveSafetyDocument>,
    @InjectModel(BrokerOrder.name) private readonly orderModel: Model<BrokerOrderDocument>,
    @InjectModel(BrokerConnection.name) private readonly connectionModel: Model<BrokerConnectionDocument>,
    private readonly config: ConfigService,
    @Inject(MARKET_DATA_PROVIDER) private readonly marketData: MarketDataProvider,
    private readonly upstox: UpstoxService,
  ) {}

  private async settings(userId: string): Promise<LiveSafetySettingsDto> {
    const doc = await this.safetyModel.findOne({ userId: new Types.ObjectId(userId) });
    if (!doc) return { ...DEFAULTS };
    const { killSwitch, killReason, maxOrderValue, maxOrdersPerDay, dailyLossLimit } = doc;
    return { killSwitch, ...(killReason ? { killReason } : {}), maxOrderValue, maxOrdersPerDay, dailyLossLimit };
  }

  async status(userId: string): Promise<LiveStatusDto> {
    const settings = await this.settings(userId);
    const enabled = this.config.get<string>('BROKER_EXECUTION_ENABLED', 'false') === 'true';
    // A record without a broker token is only the user's consent, not a login.
    const connected = await this.connectionModel.countDocuments({
      userId: new Types.ObjectId(userId),
      status: 'CONNECTED',
      encryptedTokenRef: { $exists: true, $not: /^vault:\/\/pending/ },
    });
    const checks: LiveCheckDto[] = [
      { id: 'SERVER', label: 'Live orders allowed on this server', ok: enabled, detail: enabled ? undefined : 'BROKER_EXECUTION_ENABLED is off' },
      { id: 'BROKER', label: 'Broker account connected', ok: connected > 0, detail: connected > 0 ? undefined : 'Connect one under Brokers & Tax' },
      { id: 'KILL_SWITCH', label: 'Your kill switch is off', ok: !settings.killSwitch },
      { id: 'SENDING', label: 'Orders are sent to the broker', ok: false, detail: 'No broker order API is connected: an order is only recorded here' },
    ];
    return { settings, checks, ready: checks.every((c) => c.ok) };
  }

  async update(userId: string, input: Partial<LiveSafetySettingsDto>): Promise<LiveStatusDto> {
    const changes = { ...input };
    if (changes.killReason !== undefined) changes.killReason = changes.killReason.trim();
    if (changes.killSwitch === false) changes.killReason = '';
    const owner = new Types.ObjectId(userId);
    await this.safetyModel.findOneAndUpdate({ userId: owner }, { $set: changes, $setOnInsert: { userId: owner } }, { upsert: true });
    return this.status(userId);
  }

  /** Why the user's own limits would turn this order down. Saves nothing. */
  async refusals(
    userId: string,
    order: { symbol: string; side: 'BUY' | 'SELL'; quantity: number; orderType: 'MARKET' | 'LIMIT' | 'STOP'; price?: number },
    { email = '', now = new Date() }: { email?: string; now?: Date } = {},
  ): Promise<LiveOrderCheckDto> {
    const settings = await this.settings(userId);
    const symbol = order.symbol.toUpperCase().trim();
    const price =
      order.orderType !== 'MARKET' && order.price
        ? order.price
        : await this.marketData.getQuote(symbol).then((q) => q?.price).catch(() => undefined);
    const estimatedValue = price ? Math.round(price * order.quantity * 100) / 100 : null;

    const at = { MARKET: 'market', LIMIT: 'limit', STOP: 'stop-loss at' }[order.orderType];
    const preview = `${order.side} ${order.quantity} ${symbol} · ${at}${order.orderType !== 'MARKET' && order.price ? ` ${rupees(order.price)}` : ''}`;

    const reasons: string[] = [];
    if (settings.killSwitch) reasons.push(settings.killReason ? `Your kill switch is on: ${settings.killReason}` : 'Your kill switch is on');
    if (estimatedValue === null) reasons.push(`No price for ${symbol}, so its value cannot be checked`);
    else if (estimatedValue > settings.maxOrderValue) {
      reasons.push(`Order value ${rupees(estimatedValue)} is above your limit of ${rupees(settings.maxOrderValue)}`);
    }
    const today = await this.orderModel.countDocuments({ userId: new Types.ObjectId(userId), createdAt: { $gte: istDayStart(now) } });
    if (today >= settings.maxOrdersPerDay) reasons.push(`You have already placed ${today} of ${settings.maxOrdersPerDay} live orders today`);

    const notes: string[] = [];
    const day = await this.upstox.todayPnl({ sub: userId, email });
    const todayPnl = day.connected ? day.pnl : null;
    if (!day.connected) notes.push('Daily loss limit not checked: Upstox is not connected');
    else if (todayPnl === null) reasons.push("Today's profit and loss could not be read from Upstox, so your daily loss limit cannot be checked");
    else if (-todayPnl >= settings.dailyLossLimit) {
      reasons.push(`Today's loss in Upstox is ${rupees(-todayPnl)}, which reaches your daily limit of ${rupees(settings.dailyLossLimit)}`);
    }
    return { preview, estimatedValue, todayPnl, reasons, notes };
  }
}
