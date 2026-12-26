import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

export type PaperAutomationSettingsDocument = HydratedDocument<PaperAutomationSettings>;

/** Per paper account. Automation is off unless `enabled` is set. */
@Schema({ collection: 'paperAutomationSettings', timestamps: true })
export class PaperAutomationSettings {
  @Prop({ type: Types.ObjectId, required: true, unique: true })
  accountId!: Types.ObjectId;

  @Prop({ type: Types.ObjectId, required: true })
  userId!: Types.ObjectId;

  @Prop({ type: Boolean, default: false })
  enabled!: boolean;

  @Prop({ type: [String], default: [] })
  symbols!: string[];

  @Prop({ type: Number, default: 1 })
  quantity!: number;
}

export const PaperAutomationSettingsSchema = SchemaFactory.createForClass(PaperAutomationSettings);
