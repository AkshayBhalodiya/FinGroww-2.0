import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

export type UserSetupPreferenceDocument = HydratedDocument<UserSetupPreference>;

@Schema({ collection: 'userSetupPreferences', timestamps: true })
export class UserSetupPreference {
  @Prop({ type: Types.ObjectId, ref: 'User', required: true })
  userId!: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'Setup', required: true })
  setupId!: Types.ObjectId;

  @Prop({ type: String, enum: ['SAVED', 'DISMISSED'], required: true })
  state!: 'SAVED' | 'DISMISSED';
}

export const UserSetupPreferenceSchema = SchemaFactory.createForClass(UserSetupPreference);
UserSetupPreferenceSchema.index({ userId: 1, setupId: 1 }, { unique: true });
