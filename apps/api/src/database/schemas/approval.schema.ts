import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

export const APPROVAL_ACTIONS = ['SET_ROLE', 'GRANT_SUBSCRIPTION'] as const;
export type ApprovalAction = (typeof APPROVAL_ACTIONS)[number];

export type ApprovalDocument = HydratedDocument<Approval>;

/** Maker-checker request (Phase 3 D5). The change is applied only when a different super admin approves. */
@Schema({ collection: 'admin_approvals', timestamps: true })
export class Approval {
  @Prop({ type: String, required: true, enum: APPROVAL_ACTIONS })
  action!: ApprovalAction;

  @Prop({ type: Object, required: true })
  payload!: Record<string, unknown>;

  @Prop({ type: Types.ObjectId, ref: 'User', required: true, index: true })
  requestedBy!: Types.ObjectId;

  @Prop({ type: String, required: true, enum: ['PENDING', 'APPROVED', 'REJECTED', 'APPLIED'], default: 'PENDING', index: true })
  status!: 'PENDING' | 'APPROVED' | 'REJECTED' | 'APPLIED';

  @Prop({ type: Types.ObjectId, ref: 'User' })
  reviewedBy?: Types.ObjectId;

  @Prop()
  reason?: string;

  @Prop({ required: true })
  expiresAt!: Date;
}

export const ApprovalSchema = SchemaFactory.createForClass(Approval);
