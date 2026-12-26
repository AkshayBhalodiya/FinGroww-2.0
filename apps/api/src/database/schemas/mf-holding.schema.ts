import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

export type MfHoldingDocument = HydratedDocument<MfHolding>;

@Schema({ collection: 'mf_holdings', timestamps: true })
export class MfHolding {
  @Prop({ type: Types.ObjectId, ref: 'User', required: true, index: true })
  userId!: Types.ObjectId;

  @Prop({ required: true, uppercase: true, trim: true })
  schemeCode!: string;

  @Prop({ required: true })
  units!: number;

  @Prop({ required: true })
  avgNav!: number;
}

export const MfHoldingSchema = SchemaFactory.createForClass(MfHolding);
MfHoldingSchema.index({ userId: 1, schemeCode: 1 }, { unique: true });
