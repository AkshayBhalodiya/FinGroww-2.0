import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';
import { SetupDirection } from '@atp/types';

export type JournalEntryDocument = HydratedDocument<JournalEntry>;

@Schema({ collection: 'journalEntries', timestamps: true })
export class JournalEntry {
  @Prop({ type: Types.ObjectId, ref: 'User', required: true, index: true })
  userId!: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'Trade' })
  tradeId?: Types.ObjectId;

  @Prop({ required: true, uppercase: true, trim: true })
  symbol!: string;

  @Prop({ type: String, enum: Object.values(SetupDirection), required: true })
  direction!: SetupDirection;

  @Prop({ required: true })
  entryPrice!: number;

  @Prop()
  exitPrice?: number;

  @Prop({ required: true })
  quantity!: number;

  @Prop({ default: 0 })
  charges!: number;

  @Prop()
  netPnl?: number;

  @Prop()
  strategyTag?: string;

  @Prop()
  emotionTag?: string;

  @Prop()
  mistakeTag?: string;

  @Prop()
  notes?: string;

  @Prop({ default: 'MANUAL', enum: ['MANUAL', 'PAPER'] })
  source!: 'MANUAL' | 'PAPER';

  @Prop()
  paperTradeRef?: string;
}

export const JournalEntrySchema = SchemaFactory.createForClass(JournalEntry);
JournalEntrySchema.index({ userId: 1, createdAt: -1 });
JournalEntrySchema.index({ userId: 1, tradeId: 1 }, { unique: true, sparse: true });
JournalEntrySchema.index({ userId: 1, paperTradeRef: 1 }, { unique: true, sparse: true });
