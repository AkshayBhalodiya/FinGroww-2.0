import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

export type LoginEventDocument = HydratedDocument<LoginEvent>;

/** One sign-in attempt for a known user. Unknown emails are not recorded: there is no user to attach them to. No secret is stored. */
@Schema({ collection: 'loginEvents', timestamps: true })
export class LoginEvent {
  @Prop({ type: Types.ObjectId, ref: 'User', required: true })
  userId!: Types.ObjectId;

  @Prop({ type: String, enum: ['SUCCESS', 'FAILURE'], required: true })
  outcome!: 'SUCCESS' | 'FAILURE';

  @Prop()
  ipAddress?: string;

  @Prop()
  userAgent?: string;

  /** Set by Mongoose timestamps; declared for typing only (no @Prop). */
  createdAt!: Date;
}

export const LoginEventSchema = SchemaFactory.createForClass(LoginEvent);
LoginEventSchema.index({ userId: 1, createdAt: -1 });
