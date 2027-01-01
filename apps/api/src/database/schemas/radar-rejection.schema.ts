import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

export type RadarRejectionDocument = HydratedDocument<RadarRejection>;

/** A setup the scanner refused, with the levels it would have traded, so it can be replayed later. */
@Schema({ collection: 'radarRejections', timestamps: true })
export class RadarRejection {
  /** symbol | service | IST day: the first refusal of a day is the one kept. */
  @Prop({ type: String, required: true, unique: true })
  key!: string;

  @Prop({ type: String, required: true })
  symbol!: string;

  @Prop({ type: String, enum: ['DIRECTIONAL', 'SWING', 'POSITIONAL'], required: true })
  service!: 'DIRECTIONAL' | 'SWING' | 'POSITIONAL';

  @Prop({ type: String, required: true })
  gate!: string;

  @Prop({ type: String, required: true })
  reason!: string;

  @Prop({ type: String, enum: ['BUY', 'SELL'], required: true })
  direction!: 'BUY' | 'SELL';

  @Prop({ type: Number, required: true })
  entry!: number;

  @Prop({ type: Number, required: true })
  stop!: number;

  @Prop({ type: Number, required: true })
  target!: number;

  @Prop({ type: Date, required: true, index: true })
  rejectedAt!: Date;
}

export const RadarRejectionSchema = SchemaFactory.createForClass(RadarRejection);
