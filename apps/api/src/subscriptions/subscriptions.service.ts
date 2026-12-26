import { Injectable, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ConfigService } from '@nestjs/config';
import { Model, Types } from 'mongoose';
import { createHmac, randomUUID, timingSafeEqual } from 'crypto';
import { SubscriptionPlanDto, UserSubscriptionDto } from '@atp/types';
import { Subscription, SubscriptionDocument } from '../database/schemas/subscription.schema';
import { WebhookEvent, WebhookEventDocument } from '../database/schemas/webhook-event.schema';

@Injectable()
export class SubscriptionsService {
  constructor(
    @InjectModel(Subscription.name) private readonly subModel: Model<SubscriptionDocument>,
    @InjectModel(WebhookEvent.name) private readonly webhookModel: Model<WebhookEventDocument>,
    private readonly configService: ConfigService,
  ) {}

  getPlans(): SubscriptionPlanDto[] {
    return [
      {
        code: 'FREE',
        name: 'Free',
        monthlyInr: 0,
        annualInr: 0,
        features: ['Delayed market overview', 'Limited AI Trade Desk setups', '1 Watchlist', 'Basic TradeJournal'],
      },
      {
        code: 'PREMIUM',
        name: 'Premium',
        monthlyInr: 999,
        annualInr: 9990,
        features: ['Custom AND/OR Scanners', 'Option Chain & Greeks', 'Grounded AI Assistant', 'Portfolio Health'],
      },
      {
        code: 'PRO',
        name: 'Pro',
        monthlyInr: 1999,
        annualInr: 19990,
        features: ['All Premium features', 'Multi-leg Strategy Payoff & Stress Tests', 'Priority Alerts & Exports'],
      },
    ];
  }

  async getMySubscription(userId: string): Promise<UserSubscriptionDto> {
    const uid = new Types.ObjectId(userId);
    let sub = await this.subModel.findOne({ userId: uid });
    if (!sub) {
      sub = await this.subModel.create({
        userId: uid,
        planCode: 'FREE',
        status: 'ACTIVE',
        billingPeriod: 'MONTHLY',
      });
    }
    return {
      planCode: sub.planCode,
      status: sub.status,
      billingPeriod: sub.billingPeriod,
      validUntil: sub.validUntil?.toISOString(),
    };
  }

  createCheckout(userId: string, planCode: 'PREMIUM' | 'PRO', billingPeriod: 'MONTHLY' | 'ANNUAL') {
    return {
      checkoutId: `chk_${randomUUID()}`,
      userId,
      planCode,
      billingPeriod,
      status: 'PENDING_PAYMENT',
      note: 'Subscription activates only after verified payment webhook confirmation.',
    };
  }

  verifyWebhookSignature(rawPayload: string, signatureHeader: string | undefined): boolean {
    if (!signatureHeader) return false;
    // Phase 3 D1: no default in production. Dev keeps the default so local webhooks still work.
    const configured = this.configService.get<string>('PAYMENT_WEBHOOK_SECRET');
    const isProduction = this.configService.get<string>('nodeEnv') === 'production';
    if (!configured && isProduction) {
      throw new ServiceUnavailableException({ code: 'WEBHOOK_NOT_CONFIGURED', message: 'Payment webhook secret is not configured' });
    }
    const secret = configured ?? 'dev-webhook-secret';
    const expected = createHmac('sha256', secret).update(rawPayload).digest('hex');
    const a = Buffer.from(signatureHeader.trim());
    const b = Buffer.from(expected);
    return a.length === b.length && timingSafeEqual(a, b);
  }

  async handlePaymentWebhook(
    provider: string,
    signature: string | undefined,
    body: {
      eventId: string;
      eventType: string;
      userId: string;
      planCode: 'PREMIUM' | 'PRO';
      billingPeriod: 'MONTHLY' | 'ANNUAL';
      paymentStatus: 'CAPTURED' | 'FAILED';
    },
  ): Promise<{ processed: boolean; duplicate?: boolean }> {
    const raw = JSON.stringify(body);
    if (!this.verifyWebhookSignature(raw, signature)) {
      throw new UnauthorizedException({
        code: 'INVALID_WEBHOOK_SIGNATURE',
        message: 'Invalid payment webhook signature',
      });
    }

    const existing = await this.webhookModel.findOne({ eventId: body.eventId });
    if (existing) {
      return { processed: true, duplicate: true };
    }

    // Phase 3 Task 2: the unique eventId index decides a race. A lost race is a duplicate, not a 500.
    try {
      await this.webhookModel.create({
        provider,
        eventId: body.eventId,
        eventType: body.eventType,
        payload: body as unknown as Record<string, unknown>,
      });
    } catch (err) {
      if ((err as { code?: number }).code === 11000) return { processed: true, duplicate: true };
      throw err;
    }

    if (body.paymentStatus === 'CAPTURED' && Types.ObjectId.isValid(body.userId)) {
      const days = body.billingPeriod === 'ANNUAL' ? 365 : 30;
      await this.subModel.findOneAndUpdate(
        { userId: new Types.ObjectId(body.userId) },
        {
          $set: {
            planCode: body.planCode,
            status: 'ACTIVE',
            billingPeriod: body.billingPeriod,
            validUntil: new Date(Date.now() + days * 24 * 60 * 60 * 1000),
          },
        },
        { upsert: true },
      );
    }

    return { processed: true };
  }
}
