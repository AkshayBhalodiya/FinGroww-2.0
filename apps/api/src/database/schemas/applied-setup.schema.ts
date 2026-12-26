import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';
import { TradeMode } from '@atp/types';

export type AppliedSetupDocument = HydratedDocument<AppliedSetup>;

@Schema({ collection: 'appliedSetups', timestamps: true })
export class AppliedSetup {
  @Prop({ type: Types.ObjectId, ref: 'User', required: true, index: true })
  userId!: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'Setup', required: true, index: true })
  setupId!: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'Trade', required: true })
  tradeId!: Types.ObjectId;

  @Prop({ type: String, enum: Object.values(TradeMode), required: true })
  mode!: TradeMode;

  @Prop({ required: true })
  quantity!: number;

  @Prop({ required: true })
  userAcknowledgedRisk!: boolean;

  @Prop({ required: true })
  idempotencyKey!: string;

  @Prop({ default: 'APPLIED' })
  preferenceState!: string;
}

export const AppliedSetupSchema = SchemaFactory.createForClass(AppliedSetup);
AppliedSetupSchema.index({ userId: 1, idempotencyKey: 1 }, { unique: true });
