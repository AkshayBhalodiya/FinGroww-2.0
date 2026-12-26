import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

export type MarketHolidayDocument = HydratedDocument<MarketHoliday>;

/** NSE trading holiday (D4). `date` is the IST calendar day, YYYY-MM-DD. Admin-managed. */
@Schema({ collection: 'market_holidays', timestamps: true })
export class MarketHoliday {
  @Prop({ required: true, unique: true, match: /^\d{4}-\d{2}-\d{2}$/ })
  date!: string;

  @Prop({ required: true, trim: true })
  name!: string;
}

export const MarketHolidaySchema = SchemaFactory.createForClass(MarketHoliday);
