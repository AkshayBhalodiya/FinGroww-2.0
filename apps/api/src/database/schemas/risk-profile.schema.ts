import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

export type RiskProfileDocument = HydratedDocument<RiskProfile>;

@Schema({ collection: 'riskProfiles', timestamps: true })
export class RiskProfile {
  @Prop({ type: Types.ObjectId, ref: 'User', required: true, unique: true })
  userId!: Types.ObjectId;

  @Prop({ required: true, default: 100000 })
  capital!: number;

  @Prop({ required: true, default: 1 })
  riskPerTradePercent!: number;

  @Prop({ required: true, default: 3000 })
  dailyLossLimit!: number;

  @Prop({ required: true, default: 7500 })
  weeklyLossLimit!: number;

  @Prop({ required: true, default: 20 })
  maxOpenPositions!: number;

  /** Stops every new auto-trade buy; exits still run. */
  @Prop({ default: false })
  autoPaused?: boolean;

  /** Most money auto-trade may have invested per paper portfolio. 0 means no cap. */
  @Prop({ default: 0 })
  autoCapital?: number;

  /** Most auto-trade buys per paper portfolio in one IST day. 0 means no limit. */
  @Prop({ default: 0 })
  maxAutoTradesPerDay?: number;
}

export const RiskProfileSchema = SchemaFactory.createForClass(RiskProfile);
