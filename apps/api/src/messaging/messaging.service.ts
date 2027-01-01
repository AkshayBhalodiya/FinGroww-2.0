import { randomBytes } from 'crypto';
import { Injectable, Logger, OnModuleDestroy, OnModuleInit, ServiceUnavailableException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import type { ChannelStatusDto } from '@atp/types';
import { AlertCategory, Notification, NotificationDocument } from '../database/schemas/notification.schema';
import { UserChannel, UserChannelDocument } from '../database/schemas/user-channel.schema';
import { UserPreference, UserPreferenceDocument } from '../database/schemas/user-preference.schema';
import { sendExpoPush } from './expo-push';
import { inQuietHours } from './messaging.rules';
import { TelegramBot } from './telegram';

const LINK_CODE_MINUTES = 15;
const POLL_MS = 3000;

/** Delivers to Telegram and phone push. The in-app notification is stored by the caller. */
@Injectable()
export class MessagingService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MessagingService.name);
  private readonly bot = process.env.TELEGRAM_BOT_TOKEN ? new TelegramBot(process.env.TELEGRAM_BOT_TOKEN) : null;
  private botName?: string;
  private timer?: NodeJS.Timeout;
  private polling = false;
  private offset = 0;

  constructor(
    @InjectModel(UserChannel.name) private readonly channels: Model<UserChannelDocument>,
    @InjectModel(UserPreference.name) private readonly preferences: Model<UserPreferenceDocument>,
    @InjectModel(Notification.name) private readonly notifications: Model<NotificationDocument>,
  ) {}

  onModuleInit(): void {
    // Linking needs the bot's incoming messages; nothing is polled without a configured bot.
    if (this.bot) this.timer = setInterval(() => void this.pollLinks(), POLL_MS);
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  private channelOf(userId: string) {
    return this.channels.findOneAndUpdate(
      { userId: new Types.ObjectId(userId) },
      { $setOnInsert: { userId: new Types.ObjectId(userId) } },
      { upsert: true, new: true },
    );
  }

  async status(userId: string): Promise<ChannelStatusDto> {
    const channel = await this.channelOf(userId);
    return {
      telegramAvailable: Boolean(this.bot),
      telegramLinked: Boolean(channel.telegramChatId),
      pushDevices: channel.pushTokens.length,
      morningBriefing: channel.morningBriefing,
    };
  }

  async createTelegramLink(userId: string): Promise<{ url: string; expiresInMinutes: number }> {
    if (!this.bot) {
      throw new ServiceUnavailableException({ code: 'TELEGRAM_NOT_CONFIGURED', message: 'Telegram alerts are not set up on this server yet' });
    }
    this.botName ??= await this.bot.username();
    const channel = await this.channelOf(userId);
    channel.linkCode = randomBytes(16).toString('hex');
    channel.linkCodeExpiresAt = new Date(Date.now() + LINK_CODE_MINUTES * 60_000);
    await channel.save();
    return { url: `https://t.me/${this.botName}?start=${channel.linkCode}`, expiresInMinutes: LINK_CODE_MINUTES };
  }

  async unlinkTelegram(userId: string): Promise<ChannelStatusDto> {
    await this.channels.updateOne({ userId: new Types.ObjectId(userId) }, { $unset: { telegramChatId: 1, linkCode: 1, linkCodeExpiresAt: 1 } });
    return this.status(userId);
  }

  /** A device belongs to whoever registered it last. */
  async addPushToken(userId: string, token: string): Promise<ChannelStatusDto> {
    await this.channels.updateMany({ userId: { $ne: new Types.ObjectId(userId) } }, { $pull: { pushTokens: token } });
    await this.channelOf(userId);
    await this.channels.updateOne({ userId: new Types.ObjectId(userId) }, { $addToSet: { pushTokens: token } });
    return this.status(userId);
  }

  async removePushToken(userId: string, token: string): Promise<ChannelStatusDto> {
    await this.channels.updateOne({ userId: new Types.ObjectId(userId) }, { $pull: { pushTokens: token } });
    return this.status(userId);
  }

  async setMorningBriefing(userId: string, enabled: boolean): Promise<ChannelStatusDto> {
    await this.channelOf(userId);
    await this.channels.updateOne({ userId: new Types.ObjectId(userId) }, { $set: { morningBriefing: enabled } });
    return this.status(userId);
  }

  /** Goes the way a real alert does, so the user can see which channels reach them. */
  async testAlert(userId: string): Promise<ChannelStatusDto> {
    const title = 'Test alert';
    const message = 'If you can read this, alerts are reaching you here.';
    await this.notifications.create({ userId: new Types.ObjectId(userId), title, message, read: false });
    await this.notify(userId, title, message);
    return this.status(userId);
  }

  /** Never throws: a delivery problem must not break the trade or alert that caused it. */
  async notify(userId: string, title: string, body: string, category?: AlertCategory): Promise<void> {
    try {
      const channel = await this.channels.findOne({ userId: new Types.ObjectId(userId) });
      if (!channel) return;
      const preference = await this.preferences.findOne({ userId: new Types.ObjectId(userId) });
      if (preference?.notificationsEnabled === false) return;
      if (category && preference?.mutedAlerts?.includes(category)) return;
      if (inQuietHours(new Date(), preference?.quietHoursStart, preference?.quietHoursEnd)) return;

      const sends: Array<Promise<unknown>> = [];
      if (this.bot && channel.telegramChatId) sends.push(this.bot.send(channel.telegramChatId, `${title}\n${body}`));
      if (channel.pushTokens.length) {
        sends.push(
          sendExpoPush(channel.pushTokens, title, body).then((gone) =>
            gone.length ? this.channels.updateOne({ _id: channel._id }, { $pull: { pushTokens: { $in: gone } } }) : undefined,
          ),
        );
      }
      for (const result of await Promise.allSettled(sends)) {
        if (result.status === 'rejected') this.logger.warn(`Delivery failed: ${(result.reason as Error).message}`);
      }
    } catch (err) {
      this.logger.warn(`Delivery failed: ${(err as Error).message}`);
    }
  }

  private async pollLinks(): Promise<void> {
    if (!this.bot || this.polling) return;
    this.polling = true;
    try {
      for (const update of await this.bot.updates(this.offset)) {
        this.offset = update.update_id + 1;
        const code = update.message?.text?.match(/^\/start ([a-f0-9]{32})$/)?.[1];
        if (!code || !update.message) continue;
        const chatId = String(update.message.chat.id);
        const linked = await this.channels.findOneAndUpdate(
          { linkCode: code, linkCodeExpiresAt: { $gt: new Date() } },
          { $set: { telegramChatId: chatId }, $unset: { linkCode: 1, linkCodeExpiresAt: 1 } },
        );
        await this.bot.send(chatId, linked ? 'Linked. Your alerts will arrive here.' : 'That link has expired. Create a new one in the app.');
      }
    } catch (err) {
      this.logger.warn(`Telegram polling failed: ${(err as Error).message}`);
    } finally {
      this.polling = false;
    }
  }
}
