import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

export type OutboxEventDocument = HydratedDocument<OutboxEvent>;

@Schema({ collection: 'outbox', timestamps: true })
export class OutboxEvent {
  @Prop({ required: true, unique: true })
  eventId!: string;

  @Prop({ required: true })
  type!: string;

  @Prop({ required: true })
  aggregateId!: string;

  @Prop({ type: Object, required: true })
  payload!: Record<string, unknown>;

  @Prop({ default: 'PENDING', enum: ['PENDING', 'PUBLISHED', 'DEAD_LETTER'] })
  state!: 'PENDING' | 'PUBLISHED' | 'DEAD_LETTER';

  @Prop({ default: 0 })
  attempts!: number;

  @Prop({ default: () => new Date() })
  nextAttemptAt!: Date;
}

export const OutboxEventSchema = SchemaFactory.createForClass(OutboxEvent);
OutboxEventSchema.index({ state: 1, nextAttemptAt: 1 });
