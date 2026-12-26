import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';
import { SetupStatus } from '@atp/types';

export type SetupEventDocument = HydratedDocument<SetupEvent>;

@Schema({ collection: 'setupEvents', timestamps: true })
export class SetupEvent {
  @Prop({ type: Types.ObjectId, ref: 'Setup', required: true, index: true })
  setupId!: Types.ObjectId;

  @Prop({ type: String, enum: Object.values(SetupStatus), required: true })
  fromStatus!: SetupStatus;

  @Prop({ type: String, enum: Object.values(SetupStatus), required: true })
  toStatus!: SetupStatus;

  @Prop({ required: true })
  reason!: string;

  @Prop({ required: true, default: 'SYSTEM' })
  actor!: string;
}

export const SetupEventSchema = SchemaFactory.createForClass(SetupEvent);
