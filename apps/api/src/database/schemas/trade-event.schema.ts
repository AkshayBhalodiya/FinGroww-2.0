import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

export type TradeEventDocument = HydratedDocument<TradeEvent>;

@Schema({ collection: 'tradeEvents', timestamps: true })
export class TradeEvent {
  @Prop({ type: Types.ObjectId, ref: 'Trade', required: true, index: true })
  tradeId!: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'User', required: true })
  userId!: Types.ObjectId;

  @Prop({ required: true })
  eventType!: string;

  @Prop({ type: Object, default: {} })
  payload!: Record<string, unknown>;
}

export const TradeEventSchema = SchemaFactory.createForClass(TradeEvent);
