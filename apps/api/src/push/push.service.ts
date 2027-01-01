import { BadRequestException, Injectable, Logger, OnModuleDestroy, OnModuleInit, Optional, ServiceUnavailableException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import * as webpush from 'web-push';
import { AlertCategory, onNotificationSaved } from '../database/schemas/notification.schema';
import { UserPreference, UserPreferenceDocument } from '../database/schemas/user-preference.schema';
import { PushSubscription, PushSubscriptionDocument } from '../database/schemas/push-subscription.schema';

/** Only the browsers' own push services, so a made-up address cannot make the server call elsewhere. */
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /\.push\.services\.mozilla\.com$/, /\.notify\.windows\.com$/, /^web\.push\.apple\.com$/];
const MAX_DEVICES = 10;

export function isPushEndpoint(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && PUSH_HOSTS.some((host) => host.test(url.hostname));
  } catch {
    return false;
  }
}

@Injectable()
export class PushService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PushService.name);

  constructor(
    @InjectModel(PushSubscription.name) private readonly subscriptions: Model<PushSubscriptionDocument>,
    @Optional() @InjectModel(UserPreference.name) private readonly preferences?: Model<UserPreferenceDocument>,
  ) {}

  private keys(): { publicKey: string; privateKey: string } | null {
    const publicKey = process.env.VAPID_PUBLIC_KEY?.trim();
    const privateKey = process.env.VAPID_PRIVATE_KEY?.trim();
    return publicKey && privateKey ? { publicKey, privateKey } : null;
  }

  onModuleInit(): void {
    if (!this.keys()) return;
    onNotificationSaved((n) => void this.sendUnlessMuted(n));
  }

  onModuleDestroy(): void {
    onNotificationSaved(undefined);
  }

  private async sendUnlessMuted(n: { userId: Types.ObjectId; title: string; message: string; category?: AlertCategory }): Promise<void> {
    try {
      if (n.category && (await this.preferences?.findOne({ userId: n.userId }))?.mutedAlerts?.includes(n.category)) return;
    } catch (err) {
      // An unreadable preference must not lose the alert.
      this.logger.warn(`push preference read failed: ${(err as Error).message}`);
    }
    await this.sendToUser(n.userId, { title: n.title, body: n.message });
  }

  /** null when the server has no push keys, so the app can hide the switch. */
  publicKey(): string | null {
    return this.keys()?.publicKey ?? null;
  }

  async subscribe(userId: string, endpoint: string, p256dh: string, auth: string): Promise<{ subscribed: true }> {
    if (!this.keys()) {
      throw new ServiceUnavailableException({ code: 'PUSH_NOT_CONFIGURED', message: 'Notifications are not set up on the server' });
    }
    if (!isPushEndpoint(endpoint)) {
      throw new BadRequestException({ code: 'INVALID_PUSH_ENDPOINT', message: 'This browser is not supported' });
    }
    const owner = new Types.ObjectId(userId);
    // A shared browser moves to whoever signed in last.
    await this.subscriptions.findOneAndUpdate({ endpoint }, { $set: { userId: owner, p256dh, auth } }, { upsert: true });
    const extra = await this.subscriptions.find({ userId: owner }, { _id: 1 }).sort({ updatedAt: -1 }).skip(MAX_DEVICES);
    if (extra.length > 0) await this.subscriptions.deleteMany({ _id: { $in: extra.map((d) => d._id) } });
    return { subscribed: true };
  }

  async unsubscribe(userId: string, endpoint: string): Promise<{ subscribed: false }> {
    await this.subscriptions.deleteOne({ userId: new Types.ObjectId(userId), endpoint });
    return { subscribed: false };
  }

  async sendToUser(userId: Types.ObjectId, payload: { title: string; body: string }): Promise<void> {
    const keys = this.keys();
    if (!keys) return;
    try {
      const devices = await this.subscriptions.find({ userId });
      await Promise.all(
        devices.map(async (d) => {
          try {
            await webpush.sendNotification(
              { endpoint: d.endpoint, keys: { p256dh: d.p256dh, auth: d.auth } },
              JSON.stringify(payload),
              {
                TTL: 3600,
                timeout: 5000,
                vapidDetails: { subject: process.env.VAPID_SUBJECT ?? 'mailto:admin@example.com', ...keys },
              },
            );
          } catch (err) {
            const status = (err as { statusCode?: number }).statusCode;
            // The browser dropped the subscription.
            if (status === 404 || status === 410) await this.subscriptions.deleteOne({ _id: d._id });
            else this.logger.warn(`push failed: ${(err as Error).message}`);
          }
        }),
      );
    } catch (err) {
      this.logger.warn(`push failed: ${(err as Error).message}`);
    }
  }
}
