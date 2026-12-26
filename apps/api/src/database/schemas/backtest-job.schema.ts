import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';
import { BacktestTradeDto } from '@atp/types';

export type BacktestJobDocument = HydratedDocument<BacktestJob>;

@Schema({ collection: 'backtestJobs', timestamps: true })
export class BacktestJob {
  @Prop({ type: Types.ObjectId, ref: 'User', required: true, index: true })
  userId!: Types.ObjectId;

  @Prop({ required: true })
  strategyName!: string;

  @Prop({ required: true, uppercase: true })
  symbol!: string;

  @Prop({ default: '15m' })
  timeframe!: string;

  @Prop({ required: true })
  totalReturnPercent!: number;

  @Prop({ required: true })
  maxDrawdownPercent!: number;

  @Prop({ required: true })
  winRatePercent!: number;

  @Prop({ required: true })
  tradeCount!: number;

  @Prop({ required: true })
  transactionCostPerTrade!: number;

  @Prop({ type: Array, default: [] })
  trades!: BacktestTradeDto[];
}

export const BacktestJobSchema = SchemaFactory.createForClass(BacktestJob);
