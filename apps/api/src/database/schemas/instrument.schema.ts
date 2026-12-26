import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { InstrumentType, OptionType } from '@atp/types';

export type InstrumentDocument = HydratedDocument<Instrument>;

@Schema({ collection: 'instruments', timestamps: true })
export class Instrument {
  @Prop({ required: true, default: 'NSE' })
  exchange!: string;

  @Prop({ required: true, uppercase: true, trim: true, index: true })
  symbol!: string;

  @Prop({ required: true })
  name!: string;

  @Prop({ required: true, default: 'EQ' })
  segment!: string;

  @Prop({ type: String, enum: Object.values(InstrumentType), required: true })
  instrumentType!: InstrumentType;

  @Prop({ required: true, default: 1 })
  lotSize!: number;

  @Prop({ required: true, default: 0.05 })
  tickSize!: number;

  @Prop()
  expiry?: string;

  @Prop()
  strike?: number;

  @Prop({ type: String, enum: Object.values(OptionType) })
  optionType?: OptionType;
}

export const InstrumentSchema = SchemaFactory.createForClass(Instrument);
InstrumentSchema.index({ exchange: 1, symbol: 1, instrumentType: 1, expiry: 1, strike: 1, optionType: 1 }, { unique: true });
