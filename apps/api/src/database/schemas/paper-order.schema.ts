import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';
import { PaperEntryReason, SetupDirection } from '@atp/types';

export type PaperOrderDocument = HydratedDocument<PaperOrder>;

@Schema({ collection: 'paperOrders', timestamps: true })
export class PaperOrder {
  @Prop({ type: Types.ObjectId, ref: 'PaperAccount', required: true, index: true })
  accountId!: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'User', required: true, index: true })
  userId!: Types.ObjectId;

  @Prop({ required: true, uppercase: true, trim: true })
  symbol!: string;

  @Prop({ type: String, enum: Object.values(SetupDirection), required: true })
  side!: SetupDirection;

  @Prop({ required: true, enum: ['MARKET', 'LIMIT'] })
  orderType!: 'MARKET' | 'LIMIT';

  @Prop({ required: true })
  quantity!: number;

  @Prop({ required: true })
  requestedPrice!: number;

  @Prop({ trim: true })
  clientOrderId?: string;

  @Prop()
  fillPrice?: number;

  @Prop({ default: 0 })
  slippage!: number;

  /** Share of the value blocked by a futures buy; unset on older orders means the built-in rate. */
  @Prop()
  marginRate?: number;

  /** Set on stop orders. With orderType LIMIT it is a stop-limit: a limit order once this price is reached. */
  @Prop()
  triggerPrice?: number;

  @Prop()
  triggeredAt?: Date;

  @Prop({ default: 0 })
  charges!: number;

  @Prop()
  stopLoss?: number;

  /** Stop given with the order; trailing and edits change stopLoss only. */
  @Prop()
  initialStop?: number;

  @Prop()
  targetPrice?: number;

  @Prop()
  trailTarget?: number;

  /** Parts to sell on the way to the target, and the stop to hold after each. */
  @Prop({ type: [SchemaTypes.Mixed], default: undefined })
  booking?: Array<{ price: number; quantity: number; stop: number; done: boolean }>;

  @Prop({ default: false })
  trailingSl?: boolean;

  /** The stop follows the best price seen, this many percent below it. */
  @Prop()
  trailPct?: number;

  /** A waiting tip buy's part sales and trailing rule, turned into booking steps when it fills. */
  @Prop({ type: [Object], default: undefined })
  bookAt?: Array<{ price: number; pct: number }>;

  @Prop({ type: String, enum: ['TARGETS', 'COST', 'NONE'] })
  trailRule?: 'TARGETS' | 'COST' | 'NONE';

  /** When a waiting limit order traded; a market order trades at createdAt. */
  @Prop()
  filledAt?: Date;

  /** Set only on a partial fill: what was asked for. quantity is what traded. */
  @Prop({ min: 1 })
  requestedQuantity?: number;

  /** Intraday or carry forward; decides which brokerage was charged. */
  @Prop({ type: String, enum: ['NRML', 'MIS'] })
  product?: 'NRML' | 'MIS';

  @Prop()
  exitReason?: string;

  /** Strategy lab id on a BUY whose exit follows that strategy's rule instead of a target. */
  @Prop()
  labStrategy?: string;

  /** Snapshot of why the AI bought, so later rescans cannot change it. */
  @Prop({ type: Object })
  entryReason?: PaperEntryReason;

  /** Cash reserved (BUY LIMIT) or units reserved (SELL LIMIT); undefined on orders created before Task 5. */
  @Prop()
  reservedAmount?: number;

  /** Set by Mongoose timestamps; declared for typing only (no @Prop). */
  createdAt!: Date;

  @Prop({ required: true, enum: ['FILLED', 'PENDING', 'CANCELLED', 'REJECTED', 'PARTIALLY_FILLED'] })
  status!: 'FILLED' | 'PENDING' | 'CANCELLED' | 'REJECTED' | 'PARTIALLY_FILLED';

  /** Why the server cancelled it; absent when the owner did. */
  @Prop()
  cancelReason?: string;
}

export const PaperOrderSchema = SchemaFactory.createForClass(PaperOrder);
PaperOrderSchema.index({ accountId: 1, clientOrderId: 1 }, { unique: true, sparse: true });
