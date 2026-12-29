import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

export type UserChannelDocument = HydratedDocument<UserChannel>;

/** Where one user receives messages outside the app. */
@Schema({ collection: 'userChannels', timestamps: true })
export class UserChannel {
  @Prop({ type: Types.ObjectId, ref: 'User', required: true, unique: true })
  userId!: Types.ObjectId;

  @Prop({ type: String })
  telegramChatId?: string;

  @Prop({ type: String, index: true, sparse: true })
  linkCode?: string;

  @Prop({ type: Date })
  linkCodeExpiresAt?: Date;

  @Prop({ type: [String], default: [] })
  pushTokens!: string[];

  @Prop({ type: Boolean, default: true })
  morningBriefing!: boolean;

  @Prop({ type: String })
  lastBriefingDay?: string;

  /** IST date of the last evening paper trading report. */
  @Prop({ type: String })
  lastReportDay?: string;
}

export const UserChannelSchema = SchemaFactory.createForClass(UserChannel);
