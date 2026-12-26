import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';
import { AlertConditionType } from '@atp/types';

export type AlertRuleDocument = HydratedDocument<AlertRule>;

@Schema({ collection: 'alertRules', timestamps: true })
export class AlertRule {
  @Prop({ type: Types.ObjectId, ref: 'User', required: true, index: true })
  userId!: Types.ObjectId;

  @Prop({ required: true, uppercase: true, trim: true })
  symbol!: string;

  @Prop({ type: String, enum: Object.values(AlertConditionType), required: true })
  conditionType!: AlertConditionType;

  @Prop({ required: true })
  targetValue!: number;

  @Prop({ default: true })
  isActive!: boolean;

  @Prop()
  triggeredAt?: Date;

  @Prop({ type: String, enum: ['SIMPLE', 'ADVANCED'], default: 'SIMPLE' })
  kind!: 'SIMPLE' | 'ADVANCED';

  @Prop({ type: String, enum: ['AND', 'OR'], default: 'AND' })
  logic!: 'AND' | 'OR';

  @Prop({
    type: [{ _id: false, conditionType: { type: String, required: true }, targetValue: { type: Number, required: true } }],
    default: [],
  })
  conditions!: Array<{ conditionType: string; targetValue: number }>;

  @Prop({ default: 0 })
  cooldownMinutes!: number;

  @Prop()
  lastTriggeredAt?: Date;
}

export const AlertRuleSchema = SchemaFactory.createForClass(AlertRule);
AlertRuleSchema.index({ userId: 1, isActive: 1 });
AlertRuleSchema.index({ symbol: 1, isActive: 1 });
