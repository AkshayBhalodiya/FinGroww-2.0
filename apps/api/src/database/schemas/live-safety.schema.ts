import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

export type LiveSafetyDocument = HydratedDocument<LiveSafety>;

/** The user's own brakes on live orders. */
@Schema({ collection: 'liveSafety', timestamps: true })
export class LiveSafety {
  @Prop({ type: Types.ObjectId, ref: 'User', required: true, unique: true })
  userId!: Types.ObjectId;

  @Prop({ type: Boolean, default: false })
  killSwitch!: boolean;

  @Prop({ type: String, default: '' })
  killReason?: string;

  @Prop({ type: Number, default: 100000 })
  maxOrderValue!: number;

  @Prop({ type: Number, default: 10 })
  maxOrdersPerDay!: number;

  @Prop({ type: Number, default: 5000 })
  dailyLossLimit!: number;
}

export const LiveSafetySchema = SchemaFactory.createForClass(LiveSafety);
