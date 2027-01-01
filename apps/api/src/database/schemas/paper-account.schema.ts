import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

export type PaperAccountDocument = HydratedDocument<PaperAccount>;

@Schema({ collection: 'paperAccounts', timestamps: true })
export class PaperAccount {
  @Prop({ type: Types.ObjectId, ref: 'User', required: true, index: true })
  userId!: Types.ObjectId;

  @Prop({ required: true, trim: true })
  name!: string;

  @Prop({ required: true })
  initialBalance!: number;

  @Prop({ required: true })
  cashBalance!: number;

  @Prop({ default: 0 })
  reservedCash!: number;

  @Prop({ default: 0 })
  totalChargesPaid!: number;

  @Prop({ default: 0 })
  realizedPnl!: number;

  @Prop({ default: 1 })
  version!: number;

  /** What the auto-trade loop may buy. */
  @Prop({ type: [String], default: ['STOCKS'] })
  autoInstruments?: Array<'STOCKS' | 'INDEX_OPTIONS' | 'INDEX_FUTURES'>;

  /** BALANCE: size by available cash (25% per trade). RISK: also limit by the risk-per-trade setting. */
  @Prop({ type: String, enum: ['BALANCE', 'RISK'], default: 'BALANCE' })
  autoSizing?: 'BALANCE' | 'RISK';

  /** Run auto-trade from the server, with no browser open. */
  @Prop({ default: false })
  autoTrade?: boolean;

  /** Watch a setup that fails only on price: a band around its entry, or the entry itself. */
  @Prop({ type: String, enum: ['OFF', 'RANGE', 'FIXED'], default: 'OFF' })
  priceWait?: 'OFF' | 'RANGE' | 'FIXED';

  /** Width of the RANGE band, in percent either side of the entry. */
  @Prop({ default: 0.5 })
  priceWaitBand?: number;

  /** Index option desk settings; unset fields take the defaults. */
  @Prop({ type: SchemaTypes.Mixed })
  indexDesk?: Record<string, unknown>;

  /** Breakout desk settings; unset fields take the defaults. */
  @Prop({ type: SchemaTypes.Mixed })
  comeBackDesk?: Record<string, unknown>;

  /** Auto buys wait for the owner's approval. */
  @Prop({ default: false })
  approvalRequired?: boolean;

  /** Set when the owner removes the portfolio; its orders and ledger are kept. */
  @Prop()
  deletedAt?: Date;
}

export const PaperAccountSchema = SchemaFactory.createForClass(PaperAccount);
