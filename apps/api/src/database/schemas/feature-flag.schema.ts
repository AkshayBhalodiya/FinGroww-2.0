import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { UserRole } from '@atp/types';

export type FeatureFlagDocument = HydratedDocument<FeatureFlag>;

/** Phase 3 D6: a flag is off when missing; `allowRoles` empty means every role. */
@Schema({ collection: 'feature_flags', timestamps: true })
export class FeatureFlag {
  @Prop({ required: true, unique: true, trim: true })
  key!: string;

  @Prop({ required: true, default: false })
  enabled!: boolean;

  @Prop({ type: [String], enum: Object.values(UserRole), default: [] })
  allowRoles!: UserRole[];
}

export const FeatureFlagSchema = SchemaFactory.createForClass(FeatureFlag);
