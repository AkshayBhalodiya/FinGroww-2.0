import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

export type ZthScanDocument = HydratedDocument<ZthScan>;

/** What the index desk saw on one 5-minute bar. Market data, so it belongs to no user. */
@Schema({ collection: 'zthScans' })
export class ZthScan {
  @Prop({ required: true })
  underlying!: string;

  @Prop({ required: true })
  barTime!: Date;

  @Prop({ required: true })
  signal!: boolean;

  @Prop({ required: true })
  reason!: string;

  @Prop({ required: true })
  spot!: number;

  @Prop({ type: Number })
  pcr?: number | null;
}

export const ZthScanSchema = SchemaFactory.createForClass(ZthScan);
ZthScanSchema.index({ underlying: 1, barTime: 1 }, { unique: true });
ZthScanSchema.index({ barTime: 1 }, { expireAfterSeconds: 30 * 86_400 });
