import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

export type PaperWaitingDocument = HydratedDocument<PaperWaiting>;

/** An auto-trade setup that passed everything except its price, watched until the price arrives. */
@Schema({ collection: 'paperWaiting', timestamps: true })
export class PaperWaiting {
  @Prop({ type: Types.ObjectId, required: true })
  userId!: Types.ObjectId;

  @Prop({ type: Types.ObjectId, required: true })
  accountId!: Types.ObjectId;

  /** The order's own id, so a signal is watched once and bought only once. */
  @Prop({ required: true })
  clientOrderId!: string;

  @Prop({ required: true })
  symbol!: string;

  /** The scanner setup as it was when the wait began. */
  @Prop({ type: SchemaTypes.Mixed, required: true })
  setup!: Record<string, unknown>;

  /** The price waited for: the middle of the setup's entry zone. */
  @Prop({ required: true })
  entry!: number;

  /** The price was above the entry when the wait began. */
  @Prop({ required: true })
  fromAbove!: boolean;

  @Prop({ required: true })
  adx!: number;

  /** DONE: bought or sent for approval. MISSED: the stop broke first. CANCELLED: the owner removed it. */
  @Prop({ type: String, enum: ['WAITING', 'DONE', 'MISSED', 'CANCELLED'], default: 'WAITING' })
  status!: 'WAITING' | 'DONE' | 'MISSED' | 'CANCELLED';

  createdAt?: Date;
}

export const PaperWaitingSchema = SchemaFactory.createForClass(PaperWaiting);
PaperWaitingSchema.index({ accountId: 1, clientOrderId: 1 }, { unique: true });
