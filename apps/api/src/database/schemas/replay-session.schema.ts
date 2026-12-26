import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';
import { ReplayBar } from '@atp/types';

export type ReplaySessionDocument = HydratedDocument<ReplaySession>;

@Schema({ collection: 'replaySessions', timestamps: true })
export class ReplaySession {
  @Prop({ type: Types.ObjectId, ref: 'User', required: true, index: true })
  userId!: Types.ObjectId;

  @Prop({ required: true, uppercase: true })
  symbol!: string;

  @Prop({ default: '15m' })
  timeframe!: string;

  @Prop({ default: 'PAUSED', enum: ['PAUSED', 'PLAYING', 'COMPLETED'] })
  state!: 'PAUSED' | 'PLAYING' | 'COMPLETED';

  @Prop({ default: 0 })
  cursorIndex!: number;

  @Prop({ type: Array, default: [] })
  bars!: ReplayBar[];
}

export const ReplaySessionSchema = SchemaFactory.createForClass(ReplaySession);
