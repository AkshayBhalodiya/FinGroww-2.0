import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

export type PaperProposalDocument = HydratedDocument<PaperProposal>;

/** An auto-trade buy waiting for the owner to approve it. */
@Schema({ collection: 'paperProposals', timestamps: true })
export class PaperProposal {
  @Prop({ type: Types.ObjectId, required: true })
  userId!: Types.ObjectId;

  @Prop({ type: Types.ObjectId, required: true })
  accountId!: Types.ObjectId;

  /** The order's own id, so one signal is proposed once and can be bought only once. */
  @Prop({ required: true })
  clientOrderId!: string;

  /** The buy exactly as auto-trade would have sent it. */
  @Prop({ type: SchemaTypes.Mixed, required: true })
  request!: Record<string, unknown>;

  @Prop({ type: String, enum: ['PENDING', 'APPROVED', 'REJECTED'], default: 'PENDING' })
  status!: 'PENDING' | 'APPROVED' | 'REJECTED';

  createdAt?: Date;
}

export const PaperProposalSchema = SchemaFactory.createForClass(PaperProposal);
PaperProposalSchema.index({ accountId: 1, clientOrderId: 1 }, { unique: true });
