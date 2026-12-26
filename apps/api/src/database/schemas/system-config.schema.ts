import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

export type SystemConfigDocument = HydratedDocument<SystemConfig>;

@Schema({ collection: 'systemConfigs', timestamps: true })
export class SystemConfig {
  @Prop({ required: true, unique: true, trim: true })
  key!: string;

  @Prop({ type: Object, required: true })
  value!: Record<string, unknown>;

  @Prop({ default: false })
  isFeatureFlag!: boolean;

  @Prop()
  description?: string;
}

export const SystemConfigSchema = SchemaFactory.createForClass(SystemConfig);
