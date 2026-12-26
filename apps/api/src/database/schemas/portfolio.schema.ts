import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

export type PortfolioDocument = HydratedDocument<Portfolio>;

@Schema({ _id: true })
export class HoldingEmbedded {
  @Prop({ required: true, uppercase: true, trim: true })
  symbol!: string;

  @Prop({ required: true, default: 'GENERAL' })
  sector!: string;

  @Prop({ required: true })
  quantity!: number;

  @Prop({ required: true })
  averageCost!: number;

  @Prop({ required: true })
  currentPrice!: number;

  @Prop()
  previousClose?: number;

  @Prop()
  priceUpdatedAt?: Date;
}

const HoldingEmbeddedSchema = SchemaFactory.createForClass(HoldingEmbedded);

@Schema({ collection: 'portfolios', timestamps: true })
export class Portfolio {
  @Prop({ type: Types.ObjectId, ref: 'User', required: true, index: true })
  userId!: Types.ObjectId;

  @Prop({ required: true, trim: true })
  name!: string;

  @Prop({ default: 'MANUAL_ENTRY' })
  source!: string;

  @Prop({ type: [HoldingEmbeddedSchema], default: [] })
  holdings!: HoldingEmbedded[];
}

export const PortfolioSchema = SchemaFactory.createForClass(Portfolio);
