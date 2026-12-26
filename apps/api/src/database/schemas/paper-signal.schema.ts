import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

export type PaperSignalDocument = HydratedDocument<PaperSignal>;

/** Every automation decision: an entry, or a rejection. Bar times are kept so each signal can be replayed. */
@Schema({ collection: 'paperSignals', timestamps: true })
export class PaperSignal {
  @Prop({ type: String, required: true, unique: true })
  key!: string;

  @Prop({ type: Types.ObjectId, required: true })
  accountId!: Types.ObjectId;

  @Prop({ type: Types.ObjectId, required: true })
  userId!: Types.ObjectId;

  @Prop({ type: String, required: true })
  symbol!: string;

  @Prop({ type: String, enum: ['ENTRY', 'REJECTION'], required: true })
  kind!: 'ENTRY' | 'REJECTION';

  @Prop({ type: String, enum: ['PENDING', 'OPEN', 'CLOSED', 'REJECTED'], required: true })
  status!: 'PENDING' | 'OPEN' | 'CLOSED' | 'REJECTED';

  @Prop({ type: String, required: true })
  reason!: string;

  @Prop({ type: Number, required: true })
  quantity!: number;

  @Prop({ type: Number, required: true })
  entry!: number;

  @Prop({ type: Number, required: true })
  stop!: number;

  @Prop({ type: Number, required: true })
  target!: number;

  @Prop({ type: Number, required: true })
  highestSinceEntry!: number;

  @Prop({ type: Number, default: null })
  lastPrice!: number | null;

  @Prop({ type: Date, required: true })
  openedAt!: Date;

  @Prop({ type: Date, default: null })
  barTime!: Date | null;

  @Prop({ type: String, default: null })
  exitReason!: string | null;

  @Prop({ type: String, enum: ['SIMULATED'], default: 'SIMULATED' })
  label!: 'SIMULATED';
}

export const PaperSignalSchema = SchemaFactory.createForClass(PaperSignal);
