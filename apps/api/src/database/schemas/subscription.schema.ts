import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

export type SubscriptionDocument = HydratedDocument<Subscription>;

@Schema({ collection: 'subscriptions', timestamps: true })
export class Subscription {
  @Prop({ type: Types.ObjectId, ref: 'User', required: true, unique: true })
  userId!: Types.ObjectId;

  @Prop({ required: true, enum: ['FREE', 'PREMIUM', 'PRO'], default: 'FREE' })
  planCode!: 'FREE' | 'PREMIUM' | 'PRO';

  @Prop({ required: true, enum: ['ACTIVE', 'CANCELLED', 'PAST_DUE'], default: 'ACTIVE' })
  status!: 'ACTIVE' | 'CANCELLED' | 'PAST_DUE';

  @Prop({ required: true, enum: ['MONTHLY', 'ANNUAL'], default: 'MONTHLY' })
  billingPeriod!: 'MONTHLY' | 'ANNUAL';

  @Prop()
  validUntil?: Date;
}

export const SubscriptionSchema = SchemaFactory.createForClass(Subscription);
