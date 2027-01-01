import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

export type LongTermRecordDocument = HydratedDocument<LongTermRecord>;

/** A stock that ranked near the top at a day's close. The same for everyone. */
@Schema({ collection: 'longTermRecords' })
export class LongTermRecord {
  /** IST trading date, YYYY-MM-DD. */
  @Prop({ required: true })
  day!: string;

  @Prop({ required: true })
  symbol!: string;

  @Prop({ required: true })
  name!: string;

  @Prop({ required: true })
  price!: number;

  @Prop({ required: true })
  score!: number;

  @Prop({ required: true })
  zone!: string;
}

export const LongTermRecordSchema = SchemaFactory.createForClass(LongTermRecord);
LongTermRecordSchema.index({ day: 1, symbol: 1 }, { unique: true });
