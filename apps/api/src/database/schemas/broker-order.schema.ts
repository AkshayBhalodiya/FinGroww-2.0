import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';
import { SetupDirection } from '@atp/types';

export type BrokerOrderDocument = HydratedDocument<BrokerOrder>;

@Schema({ collection: 'brokerOrders', timestamps: true })
export class BrokerOrder {
  @Prop({ type: Types.ObjectId, ref: 'User', required: true, index: true })
  userId!: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'BrokerConnection', required: true })
  connectionId!: Types.ObjectId;

  @Prop({ required: true, uppercase: true })
  symbol!: string;

  @Prop({ type: String, enum: Object.values(SetupDirection), required: true })
  side!: SetupDirection;

  @Prop({ required: true })
  quantity!: number;

  @Prop({ required: true, enum: ['MARKET', 'LIMIT'] })
  orderType!: 'MARKET' | 'LIMIT';

  @Prop()
  price?: number;

  @Prop({ required: true })
  idempotencyKey!: string;

  @Prop({ default: false })
  explicitConfirmation!: boolean;

  @Prop({ default: 'SUBMITTED', enum: ['PREVIEWED', 'SUBMITTED', 'REJECTED', 'CANCELLED', 'FILLED'] })
  status!: 'PREVIEWED' | 'SUBMITTED' | 'REJECTED' | 'CANCELLED' | 'FILLED';
}

export const BrokerOrderSchema = SchemaFactory.createForClass(BrokerOrder);
BrokerOrderSchema.index({ userId: 1, idempotencyKey: 1 }, { unique: true });
