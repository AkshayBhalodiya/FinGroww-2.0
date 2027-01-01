import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

export type ScanRunDocument = HydratedDocument<ScanRun>;

/** One pass of the stock scanner, for the activity log. */
@Schema({ collection: 'scanRuns' })
export class ScanRun {
  @Prop({ required: true })
  at!: Date;

  @Prop({ required: true })
  scanned!: number;

  @Prop({ required: true })
  found!: number;

  @Prop({ required: true })
  rejected!: number;
}

export const ScanRunSchema = SchemaFactory.createForClass(ScanRun);
ScanRunSchema.index({ at: 1 }, { expireAfterSeconds: 7 * 86_400 });
