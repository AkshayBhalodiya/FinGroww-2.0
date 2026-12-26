import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

export type UserGoalDocument = HydratedDocument<UserGoal>;

@Schema({ collection: 'userGoals', timestamps: true })
export class UserGoal {
  @Prop({ type: Types.ObjectId, ref: 'User', required: true, index: true })
  userId!: Types.ObjectId;

  @Prop({ required: true, trim: true })
  title!: string;

  @Prop({ required: true, trim: true })
  targetMetric!: string;

  @Prop({ default: false })
  completed!: boolean;
}

export const UserGoalSchema = SchemaFactory.createForClass(UserGoal);
