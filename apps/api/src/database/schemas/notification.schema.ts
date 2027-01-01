import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

export type NotificationDocument = HydratedDocument<Notification>;

export type AlertCategory = 'TRADES' | 'FILLS' | 'SIGNALS';

@Schema({ collection: 'notifications', timestamps: true })
export class Notification {
  @Prop({ type: Types.ObjectId, ref: 'User', required: true, index: true })
  userId!: Types.ObjectId;

  @Prop({ required: true })
  title!: string;

  @Prop({ required: true })
  message!: string;

  @Prop({ default: false })
  read!: boolean;

  /** Absent for messages the user cannot mute, such as their own price alerts. */
  @Prop({ type: String, enum: ['TRADES', 'FILLS', 'SIGNALS'] })
  category?: AlertCategory;
}

export const NotificationSchema = SchemaFactory.createForClass(Notification);

type NotificationListener = (n: { userId: Types.ObjectId; title: string; message: string; category?: AlertCategory }) => void;
let listener: NotificationListener | undefined;

/** Lets the push sender hear about every notification, whichever service writes it. */
export function onNotificationSaved(next: NotificationListener | undefined): void {
  listener = next;
}

NotificationSchema.post('save', (doc) => listener?.(doc));
NotificationSchema.index({ userId: 1, read: 1, createdAt: -1 });
