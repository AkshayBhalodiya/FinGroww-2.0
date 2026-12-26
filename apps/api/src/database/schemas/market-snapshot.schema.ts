import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { DataFreshness } from '@atp/types';

export type MarketSnapshotDocument = HydratedDocument<MarketSnapshot>;

@Schema({ collection: 'marketSnapshots', timestamps: true })
export class MarketSnapshot {
  @Prop({ required: true, uppercase: true, index: true })
  symbol!: string;

  @Prop({ required: true })
  lastPrice!: number;

  @Prop({ required: true, default: 0 })
  change!: number;

  @Prop({ required: true, default: 0 })
  changePercent!: number;

  @Prop({ default: 0 })
  volume!: number;

  @Prop({ type: String, enum: Object.values(DataFreshness), default: DataFreshness.DELAYED })
  freshness!: DataFreshness;

  @Prop({ required: true, default: 'CURATED_MVP_FEED' })
  source!: string;

  @Prop({ required: true })
  capturedAt!: Date;
}

export const MarketSnapshotSchema = SchemaFactory.createForClass(MarketSnapshot);
