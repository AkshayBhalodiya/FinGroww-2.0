import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

export type UserPreferenceDocument = HydratedDocument<UserPreference>;

@Schema({ collection: 'userPreferences', timestamps: true })
export class UserPreference {
  @Prop({ type: Types.ObjectId, ref: 'User', required: true, unique: true })
  userId!: Types.ObjectId;

  @Prop({ default: 'INTRADAY' })
  tradingStyle!: string;

  @Prop({ type: [String], default: ['RELIANCE', 'TCS', 'HDFCBANK'] })
  preferredInstruments!: string[];

  @Prop({ type: [String], default: ['NIFTY', 'BANKNIFTY'] })
  preferredIndices!: string[];

  @Prop({ default: 'INTERMEDIATE' })
  experienceLevel!: string;

  @Prop({ default: true })
  notificationsEnabled!: boolean;

  @Prop({ default: 'NRML', enum: ['NRML', 'MIS'] })
  defaultProduct!: 'NRML' | 'MIS';

  @Prop({ default: true })
  confirmBeforeOrder!: boolean;

  @Prop({ default: true })
  soundEnabled!: boolean;

  /** Lets the user's own market orders fill at the last price while NSE is closed. */
  @Prop({ default: false })
  afterHoursOrders!: boolean;

  /** Sells a paper future once cash and margin less its loss no longer cover the margin needed. */
  @Prop({ default: false })
  closeOnShortfall!: boolean;

  /** Paper-fill overrides; unset keeps the built-in rate for the instrument. */
  @Prop({ min: 0, max: 500 })
  brokeragePerOrder?: number;

  @Prop({ min: 0, max: 5 })
  slippagePct?: number;

  /** How paper charges are worked out; unset means FLAT. */
  @Prop({ enum: ['FLAT', 'ITEMISED'] })
  chargesModel?: 'FLAT' | 'ITEMISED';

  /** Slippage for option fills; unset uses slippagePct. */
  @Prop({ min: 0, max: 5 })
  optionSlippagePct?: number;

  /** Brokerage for intraday orders; unset uses brokeragePerOrder. */
  @Prop({ min: 0, max: 500 })
  intradayBrokerage?: number;

  /** Delivery brokerage as a percent of order value, capped at brokeragePerOrder; unset charges the flat amount. */
  @Prop({ min: 0, max: 5 })
  deliveryBrokeragePct?: number;

  /** The same for intraday shares and futures, capped at the intraday amount. */
  @Prop({ min: 0, max: 0.5 })
  intradayBrokeragePct?: number;

  /** Largest part of the day's traded volume one market order may take; unset fills in full. */
  @Prop({ min: 0.01, max: 100 })
  volumeSharePct?: number;

  /** Depository charge on each paper share sale; unset charges nothing. */
  @Prop({ min: 0, max: 100 })
  dpCharge?: number;

  /** Largest value of one paper buy; unset has no limit. */
  @Prop({ min: 1000, max: 1000000000 })
  maxOrderValue?: number;

  /** IST time, HH:MM, from which intraday (MIS) paper positions are sold; unset means 15:20. */
  @Prop()
  intradaySquareOff?: string;

  /** Percent of an index future's value blocked as margin; unset uses the built-in 15. */
  @Prop({ min: 10, max: 100 })
  futureMarginPct?: number;

  /** Cash for a new paper account when the caller names no amount. */
  @Prop({ min: 1000, max: 1000000000 })
  startingCash?: number;

  /** Alert categories that are not pushed to Telegram, phone or browser. */
  @Prop({ type: [String], default: [] })
  mutedAlerts!: string[];

  @Prop()
  quietHoursStart?: string;

  @Prop()
  quietHoursEnd?: string;

  /** Consent ledger: key -> { granted, version, at }. Never deleted, only superseded. */
  @Prop({ type: Object, default: {} })
  consents!: Record<string, { granted: boolean; version: string; at: string }>;
}

export const UserPreferenceSchema = SchemaFactory.createForClass(UserPreference);
