import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

export type PaperAccountDocument = HydratedDocument<PaperAccount>;

@Schema({ collection: 'paperAccounts', timestamps: true })
export class PaperAccount {
  @Prop({ type: Types.ObjectId, ref: 'User', required: true, index: true })
  userId!: Types.ObjectId;

  @Prop({ required: true, trim: true })
  name!: string;

  @Prop({ required: true })
  initialBalance!: number;

  @Prop({ required: true })
  cashBalance!: number;

  @Prop({ default: 0 })
  reservedCash!: number;

  @Prop({ default: 0 })
  totalChargesPaid!: number;

  @Prop({ default: 0 })
  realizedPnl!: number;

  @Prop({ default: 1 })
  version!: number;
}

export const PaperAccountSchema = SchemaFactory.createForClass(PaperAccount);
