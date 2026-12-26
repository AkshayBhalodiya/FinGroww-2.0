import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';
import { DataFreshness, ScannerResultItem } from '@atp/types';

export type ScannerRunDocument = HydratedDocument<ScannerRun>;

@Schema({ collection: 'scannerRuns', timestamps: true })
export class ScannerRun {
  @Prop({ type: Types.ObjectId, ref: 'ScannerDefinition', required: true, index: true })
  scannerId!: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'User', required: true })
  userId!: Types.ObjectId;

  @Prop({ default: 'COMPLETED' })
  status!: 'COMPLETED' | 'RUNNING' | 'FAILED';

  @Prop({ type: String, enum: Object.values(DataFreshness), default: DataFreshness.DELAYED })
  freshness!: DataFreshness;

  @Prop({ default: 'CURATED_MVP_FEED' })
  source!: string;

  @Prop({ type: Array, default: [] })
  results!: ScannerResultItem[];
}

export const ScannerRunSchema = SchemaFactory.createForClass(ScannerRun);
