import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

export type StrategyDocument = HydratedDocument<Strategy>;

@Schema({ collection: 'strategies', timestamps: true })
export class Strategy {
  @Prop({ required: true })
  name!: string;

  @Prop({ required: true })
  version!: string;

  @Prop({ required: true })
  ruleHash!: string;

  @Prop({ type: Object, required: true })
  parameters!: Record<string, unknown>;

  @Prop({ type: [String], default: ['15m_closed_bars'] })
  requiredInputs!: string[];

  @Prop({ default: 'ACTIVE', enum: ['DRAFT', 'ACTIVE', 'DEPRECATED'] })
  status!: 'DRAFT' | 'ACTIVE' | 'DEPRECATED';
}

export const StrategySchema = SchemaFactory.createForClass(Strategy);
StrategySchema.index({ name: 1, version: 1 }, { unique: true });
