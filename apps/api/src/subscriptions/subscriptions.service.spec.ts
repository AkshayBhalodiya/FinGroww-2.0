import { UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac } from 'crypto';
import { Types } from 'mongoose';
import { SubscriptionsService } from './subscriptions.service';

describe('SubscriptionsService', () => {
  const mockSubModel = { findOne: jest.fn(), create: jest.fn(), findOneAndUpdate: jest.fn() };
  const mockWebhookModel = { findOne: jest.fn(), create: jest.fn() };
  const mockConfig = { get: jest.fn((_k: string, def: string) => def) } as unknown as ConfigService;

  let service: SubscriptionsService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new SubscriptionsService(mockSubModel as never, mockWebhookModel as never, mockConfig);
  });

  it('rejects webhook with invalid HMAC signature', async () => {
    await expect(
      service.handlePaymentWebhook('razorpay', 'bad-sig', {
        eventId: 'evt_1',
        eventType: 'payment.captured',
        userId: new Types.ObjectId().toString(),
        planCode: 'PREMIUM',
        billingPeriod: 'MONTHLY',
        paymentStatus: 'CAPTURED',
      }),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('reconciles valid signed webhook and deduplicates duplicate events', async () => {
    const payload = {
      eventId: 'evt_2',
      eventType: 'payment.captured',
      userId: new Types.ObjectId().toString(),
      planCode: 'PREMIUM' as const,
      billingPeriod: 'MONTHLY' as const,
      paymentStatus: 'CAPTURED' as const,
    };
    const sig = createHmac('sha256', 'dev-webhook-secret').update(JSON.stringify(payload)).digest('hex');

    mockWebhookModel.findOne.mockResolvedValueOnce(null).mockResolvedValueOnce({ eventId: 'evt_2' });
    mockWebhookModel.create.mockResolvedValue(undefined);
    mockSubModel.findOneAndUpdate.mockResolvedValue(undefined);

    const first = await service.handlePaymentWebhook('razorpay', sig, payload);
    expect(first).toEqual({ processed: true });
    expect(mockSubModel.findOneAndUpdate).toHaveBeenCalledTimes(1);

    const second = await service.handlePaymentWebhook('razorpay', sig, payload);
    expect(second).toEqual({ processed: true, duplicate: true });
    expect(mockSubModel.findOneAndUpdate).toHaveBeenCalledTimes(1);
  });
  describe('Phase 3 Task 2: webhook hardening', () => {
    const payload = {
      eventId: 'evt_race',
      eventType: 'payment.captured',
      userId: new Types.ObjectId().toString(),
      planCode: 'PREMIUM' as const,
      billingPeriod: 'MONTHLY' as const,
      paymentStatus: 'CAPTURED' as const,
    };

    it('refuses to verify in production when the webhook secret is unset (WEBHOOK_NOT_CONFIGURED)', () => {
      const prod = { get: jest.fn((k: string) => (k === 'nodeEnv' ? 'production' : undefined)) } as unknown as ConfigService;
      const prodService = new SubscriptionsService(mockSubModel as never, mockWebhookModel as never, prod);
      let caught: unknown;
      try {
        prodService.verifyWebhookSignature('{}', 'anything');
      } catch (err) {
        caught = err;
      }
      expect((caught as { response?: { code?: string } }).response?.code).toBe('WEBHOOK_NOT_CONFIGURED');
    });

    it('two identical deliveries at once apply one subscription change; the second answers duplicate, not 500 (Review Focus 2)', async () => {
      const raw = JSON.stringify(payload);
      const sig = createHmac('sha256', 'dev-webhook-secret').update(raw).digest('hex');
      mockWebhookModel.findOne.mockResolvedValue(null);
      const duplicateKey = Object.assign(new Error('E11000 duplicate key'), { code: 11000 });
      mockWebhookModel.create.mockResolvedValueOnce({}).mockRejectedValueOnce(duplicateKey);
      mockSubModel.findOneAndUpdate.mockResolvedValue({});

      const [first, second] = await Promise.all([
        service.handlePaymentWebhook('razorpay', sig, payload),
        service.handlePaymentWebhook('razorpay', sig, payload),
      ]);

      expect(mockSubModel.findOneAndUpdate).toHaveBeenCalledTimes(1);
      expect(first).toEqual({ processed: true });
      expect(second).toEqual({ processed: true, duplicate: true });
    });
  });
});
