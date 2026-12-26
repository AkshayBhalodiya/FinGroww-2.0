import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

export type DeveloperApiKeyDocument = HydratedDocument<DeveloperApiKey>;

@Schema({ collection: 'developerApiKeys', timestamps: true })
export class DeveloperApiKey {
  @Prop({ type: Types.ObjectId, ref: 'User', required: true, index: true })
  userId!: Types.ObjectId;

  @Prop({ required: true, trim: true })
  name!: string;

  @Prop({ required: true })
  prefix!: string;

  @Prop({ required: true, unique: true })
  keyHash!: string;

  @Prop({ type: [String], default: ['read:market'] })
  scopes!: string[];

  @Prop({ default: false })
  revoked!: boolean;
}

export const DeveloperApiKeySchema = SchemaFactory.createForClass(DeveloperApiKey);
