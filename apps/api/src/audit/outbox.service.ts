import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { randomUUID } from 'crypto';
import { OutboxEvent, OutboxEventDocument } from '../database/schemas/outbox-event.schema';

@Injectable()
export class OutboxService {
  private readonly logger = new Logger(OutboxService.name);

  constructor(
    @InjectModel(OutboxEvent.name) private readonly outboxModel: Model<OutboxEventDocument>,
  ) {}

  async enqueue(type: string, aggregateId: string, payload: Record<string, unknown>): Promise<string> {
    const eventId = `evt_${randomUUID()}`;
    try {
      await this.outboxModel.create({
        eventId,
        type,
        aggregateId,
        payload,
        state: 'PENDING',
        attempts: 0,
        nextAttemptAt: new Date(),
      });
    } catch (error) {
      this.logger.warn(`Failed to enqueue outbox event (${type}): ${(error as Error).message}`);
    }
    return eventId;
  }

  async markPublished(eventId: string): Promise<void> {
    await this.outboxModel.updateOne({ eventId }, { $set: { state: 'PUBLISHED' } });
  }
}
