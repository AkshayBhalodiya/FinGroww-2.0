import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { UserRole, UserStatus } from '@atp/types';

export type UserDocument = HydratedDocument<User>;

@Schema({ collection: 'users', timestamps: true })
export class User {
  @Prop({ required: true, unique: true, lowercase: true, trim: true })
  email!: string;

  @Prop({ unique: true, sparse: true, trim: true })
  mobile?: string;

  @Prop({ required: true })
  passwordHash!: string;

  @Prop({ required: true, trim: true })
  displayName!: string;

  @Prop({ trim: true })
  jobTitle?: string;

  @Prop({ type: String, enum: Object.values(UserRole), default: UserRole.FREE })
  role!: UserRole;

  @Prop({ type: String, enum: Object.values(UserStatus), default: UserStatus.PENDING_VERIFICATION })
  status!: UserStatus;

  @Prop({ default: 'en' })
  preferredLanguage!: string;

  @Prop({ default: 'Asia/Kolkata' })
  timezone!: string;

  @Prop({ default: false })
  emailVerified!: boolean;

  @Prop({ default: false })
  mobileVerified!: boolean;

  @Prop({ default: false })
  mfaEnabled!: boolean;

  /** TOTP secret, AES-256-GCM encrypted with MFA_ENCRYPTION_KEY (Phase 3 D3). Never returned by the API. */
  @Prop()
  mfaSecretEncrypted?: string;

  /** Last accepted TOTP step; a code at or before it is a replay (Phase 3 D2). */
  @Prop()
  mfaLastStep?: number;

  /** SHA-256 hashes of unused recovery codes (Phase 3 D3). */
  @Prop({ type: [String], default: [] })
  mfaRecoveryCodeHashes!: string[];

  /** Wrong sign-ins before this moment no longer count towards the temporary lock. */
  @Prop()
  passwordChangedAt?: Date;

  /** Set when the user asks for account deletion; processed by staff after the retention check. */
  @Prop()
  deletionRequestedAt?: Date;
}

export const UserSchema = SchemaFactory.createForClass(User);
