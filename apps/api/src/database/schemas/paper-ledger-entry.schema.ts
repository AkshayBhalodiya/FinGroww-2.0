import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

export type PaperLedgerEntryDocument = HydratedDocument<PaperLedgerEntry>;

@Schema({ collection: 'paperLedgerEntries', timestamps: true })
export class PaperLedgerEntry {
  @Prop({ type: Types.ObjectId, ref: 'PaperAccount', required: true, index: true })
  accountId!: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'PaperOrder', required: true })
  orderId!: Types.ObjectId;

  @Prop({ unique: true, sparse: true })
  fillKey?: string;

  @Prop({ required: true })
  cashDelta!: number;

  @Prop({ required: true })
  charges!: number;

  @Prop({ required: true })
  description!: string;
}

export const PaperLedgerEntrySchema = SchemaFactory.createForClass(PaperLedgerEntry);
