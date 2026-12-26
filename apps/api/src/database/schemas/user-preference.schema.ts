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

  @Prop()
  quietHoursStart?: string;

  @Prop()
  quietHoursEnd?: string;

  /** Consent ledger: key -> { granted, version, at }. Never deleted, only superseded. */
  @Prop({ type: Object, default: {} })
  consents!: Record<string, { granted: boolean; version: string; at: string }>;
}

export const UserPreferenceSchema = SchemaFactory.createForClass(UserPreference);
