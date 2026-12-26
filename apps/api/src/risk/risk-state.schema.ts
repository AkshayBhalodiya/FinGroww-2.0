import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

export type RiskStateDocument = HydratedDocument<RiskStateRecord>;

/** One document per user. Mirrors `RiskState` in risk-supervisor.ts. */
@Schema({ collection: 'riskStates', timestamps: true })
export class RiskStateRecord {
  @Prop({ type: Types.ObjectId, required: true, unique: true })
  userId!: Types.ObjectId;

  @Prop({ type: Number, default: 0 })
  consecutiveLosses!: number;

  @Prop({ type: Date, default: null })
  cooldownUntil!: Date | null;

  @Prop({ type: String, required: true })
  dayKey!: string;

  @Prop({ type: Number, default: 0 })
  dayStartCapital!: number;

  @Prop({ type: Number, default: 0 })
  dayPnl!: number;

  @Prop({ type: Number, default: 0 })
  openPositions!: number;
}

export const RiskStateSchema = SchemaFactory.createForClass(RiskStateRecord);
