import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { OtpChannel, OtpPurpose } from '@atp/types';

export type OtpChallengeDocument = HydratedDocument<OtpChallenge>;

@Schema({ collection: 'otpChallenges', timestamps: true })
export class OtpChallenge {
  @Prop({ required: true, lowercase: true, trim: true, index: true })
  identifier!: string;

  @Prop({ type: String, enum: Object.values(OtpChannel), required: true })
  channel!: OtpChannel;

  @Prop({ type: String, enum: Object.values(OtpPurpose), required: true })
  purpose!: OtpPurpose;

  @Prop({ required: true })
  codeHash!: string;

  @Prop({ default: 0 })
  attempts!: number;

  @Prop({ default: false })
  consumed!: boolean;

  @Prop({ required: true, expires: 0 })
  expiresAt!: Date;
}

export const OtpChallengeSchema = SchemaFactory.createForClass(OtpChallenge);
OtpChallengeSchema.index({ identifier: 1, purpose: 1, consumed: 1 });
