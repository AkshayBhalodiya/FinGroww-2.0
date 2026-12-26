import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';
import { CandleInterval } from '@atp/types';

export type CandleDocument = HydratedDocument<Candle>;

@Schema({ collection: 'candles', timestamps: true })
export class Candle {
  @Prop({ type: Types.ObjectId, ref: 'Instrument', required: true })
  instrumentId!: Types.ObjectId;

  @Prop({ type: String, enum: Object.values(CandleInterval), required: true })
  interval!: CandleInterval;

  @Prop({ required: true })
  openTime!: Date;

  @Prop({ required: true })
  open!: number;

  @Prop({ required: true })
  high!: number;

  @Prop({ required: true })
  low!: number;

  @Prop({ required: true })
  close!: number;

  @Prop({ required: true, min: 0 })
  volume!: number;

  @Prop({ required: true })
  source!: string;

  @Prop({ required: true, default: true })
  isClosed!: boolean;
}

export const CandleSchema = SchemaFactory.createForClass(Candle);
CandleSchema.index(
  { instrumentId: 1, interval: 1, openTime: 1, source: 1 },
  { unique: true },
);
