import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

export type SignalEvaluationDocument = HydratedDocument<SignalEvaluation>;

@Schema({ collection: 'signalEvaluations', timestamps: true })
export class SignalEvaluation {
  @Prop({ required: true })
  strategyId!: string;

  @Prop({ required: true })
  instrumentId!: string;

  @Prop({ required: true })
  interval!: string;

  @Prop({ required: true })
  barCloseTime!: Date;

  @Prop({ type: [String], default: [] })
  inputRefs!: string[];

  @Prop({ type: Object, default: {} })
  metrics!: Record<string, unknown>;

  @Prop({ type: [String], default: [] })
  passedRules!: string[];

  @Prop({ type: [String], default: [] })
  rejectedReasons!: string[];

  @Prop({ required: true })
  band!: 'CANDIDATE' | 'WATCH' | 'REJECTED';

  @Prop({ required: true })
  score!: number;

  @Prop({ required: true })
  evaluatedAt!: Date;
}

export const SignalEvaluationSchema = SchemaFactory.createForClass(SignalEvaluation);
SignalEvaluationSchema.index(
  { strategyId: 1, instrumentId: 1, interval: 1, barCloseTime: 1 },
  { unique: true },
);
