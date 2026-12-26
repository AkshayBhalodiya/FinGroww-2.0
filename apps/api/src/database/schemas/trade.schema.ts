import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';
import { InstrumentType, SetupDirection, TradeMode, TradeStatus } from '@atp/types';

export type TradeDocument = HydratedDocument<Trade>;

@Schema({ collection: 'trades', timestamps: true })
export class Trade {
  @Prop({ type: Types.ObjectId, ref: 'User', required: true, index: true })
  userId!: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'Setup' })
  setupId?: Types.ObjectId;

  @Prop({ required: true, uppercase: true, trim: true })
  symbol!: string;

  @Prop({ type: String, enum: Object.values(InstrumentType), required: true })
  instrumentType!: InstrumentType;

  @Prop({ type: String, enum: Object.values(SetupDirection), required: true })
  direction!: SetupDirection;

  @Prop({ type: String, enum: Object.values(TradeMode), required: true })
  mode!: TradeMode;

  @Prop({ type: String, enum: Object.values(TradeStatus), default: TradeStatus.ACTIVE })
  status!: TradeStatus;

  @Prop({ required: true })
  plannedEntry!: number;

  @Prop()
  actualEntry?: number;

  @Prop({ required: true })
  stopLoss!: number;

  @Prop({ type: [Number], default: [] })
  targets!: number[];

  @Prop({ required: true })
  quantity!: number;

  @Prop()
  exitPrice?: number;

  @Prop()
  realizedPnl?: number;

  @Prop()
  notes?: string;

  @Prop({ default: false })
  brokerOrderPlaced!: boolean;
}

export const TradeSchema = SchemaFactory.createForClass(Trade);
TradeSchema.index({ userId: 1, status: 1, createdAt: -1 });
