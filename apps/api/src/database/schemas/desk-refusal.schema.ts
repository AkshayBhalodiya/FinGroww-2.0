import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

export type DeskRefusalDocument = HydratedDocument<DeskRefusal>;

/** An option an index desk did not buy because of the owner's own limits, with the levels it would have had. */
@Schema({ collection: 'deskRefusals', timestamps: true })
export class DeskRefusal {
  /** account | desk | symbol | IST day: the first refusal of a day is the one kept. */
  @Prop({ type: String, required: true, unique: true })
  key!: string;

  @Prop({ type: Types.ObjectId, ref: 'User', required: true, index: true })
  userId!: Types.ObjectId;

  @Prop({ type: String, enum: ['ZTH', 'COMEBACK'], required: true })
  desk!: 'ZTH' | 'COMEBACK';

  @Prop({ type: String, required: true })
  symbol!: string;

  @Prop({ type: String, required: true })
  gate!: string;

  @Prop({ type: String, required: true })
  reason!: string;

  @Prop({ type: Number, required: true })
  entry!: number;

  @Prop({ type: Number, required: true })
  stop!: number;

  @Prop({ type: Number, required: true })
  target!: number;

  @Prop({ type: Date, required: true, index: true })
  refusedAt!: Date;

  /** Set once the day's prices have been read; they are not served again after the next session. */
  @Prop({ type: String })
  verdict?: 'SAVED_LOSS' | 'MISSED_WINNER' | 'NEUTRAL';

  @Prop({ type: Number })
  r?: number;

  @Prop({ type: Number })
  exit?: number;

  @Prop({ type: Date })
  exitAt?: Date;
}

export const DeskRefusalSchema = SchemaFactory.createForClass(DeskRefusal);
