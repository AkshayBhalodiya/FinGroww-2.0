import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import {
  DataFreshness,
  InstrumentType,
  SetupCategory,
  SetupDirection,
  SetupLeg,
  SetupStatus,
} from '@atp/types';

export type SetupDocument = HydratedDocument<Setup>;

@Schema({ collection: 'setups', timestamps: true })
export class Setup {
  @Prop({ required: true, uppercase: true, trim: true })
  symbol!: string;

  @Prop({ type: String, enum: Object.values(InstrumentType), required: true })
  instrumentType!: InstrumentType;

  @Prop({ type: String, enum: Object.values(SetupCategory), required: true })
  category!: SetupCategory;

  @Prop({ type: String, enum: Object.values(SetupDirection), required: true })
  direction!: SetupDirection;

  @Prop({ required: true })
  strategyType!: string;

  @Prop({ required: true })
  timeframe!: string;

  @Prop({ type: Object, required: true })
  entryZone!: { min: number; max: number };

  @Prop({ required: true })
  stopLoss!: number;

  @Prop({ type: [Number], required: true })
  targets!: number[];

  @Prop({ required: true })
  riskReward!: number;

  @Prop({ required: true, default: 75 })
  score!: number;

  @Prop({ type: Object, default: {} })
  scoreComponents!: Record<string, number>;

  @Prop({ type: [String], required: true })
  rationale!: string[];

  @Prop({ required: true })
  invalidationCondition!: string;

  @Prop({ type: Array, default: [] })
  legs?: SetupLeg[];

  @Prop({ type: String, enum: Object.values(SetupStatus), default: SetupStatus.ACTIVE })
  status!: SetupStatus;

  /** Why the setup is no longer open, and when it was activated and closed. */
  @Prop()
  statusReason?: string;

  @Prop()
  activatedAt?: Date;

  @Prop()
  closedAt?: Date;

  @Prop({ type: String, enum: Object.values(DataFreshness), default: DataFreshness.DELAYED })
  freshness!: DataFreshness;

  @Prop({ required: true, default: 'CURATED_MVP_FEED' })
  source!: string;

  @Prop({ required: true })
  validUntil!: Date;

  @Prop({ required: true, default: 'v1.0.0' })
  ruleVersion!: string;

  @Prop()
  publishedAt?: Date;

  @Prop()
  signalKey?: string;

  @Prop()
  barCloseTime?: Date;
}

export const SetupSchema = SchemaFactory.createForClass(Setup);
SetupSchema.index({ status: 1, category: 1, publishedAt: -1 });
SetupSchema.index({ signalKey: 1 }, { unique: true, sparse: true });
