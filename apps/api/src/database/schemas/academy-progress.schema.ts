import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

export type AcademyProgressDocument = HydratedDocument<AcademyProgress>;

@Schema({ collection: 'academy_progress', timestamps: true })
export class AcademyProgress {
  @Prop({ type: Types.ObjectId, ref: 'User', required: true, index: true })
  userId!: Types.ObjectId;

  @Prop({ required: true })
  lessonId!: string;
}

export const AcademyProgressSchema = SchemaFactory.createForClass(AcademyProgress);
AcademyProgressSchema.index({ userId: 1, lessonId: 1 }, { unique: true });
