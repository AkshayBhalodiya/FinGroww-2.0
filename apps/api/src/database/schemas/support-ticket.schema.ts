import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

export const TICKET_STATUSES = ['OPEN', 'ANSWERED', 'CLOSED'] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];

@Schema({ _id: false })
export class SupportMessage {
  @Prop({ type: String, enum: ['USER', 'ADMIN'], required: true })
  authorRole!: 'USER' | 'ADMIN';

  @Prop({ required: true, maxlength: 4000 })
  body!: string;

  @Prop({ required: true, default: () => new Date() })
  createdAt!: Date;

  /** Staff member who wrote an ADMIN reply; never returned to users. */
  @Prop({ type: Types.ObjectId })
  staffId?: Types.ObjectId;
}
export const SupportMessageSchema = SchemaFactory.createForClass(SupportMessage);

export type SupportTicketDocument = HydratedDocument<SupportTicket>;

/** Support ticket (Phase 5 Task 4). Users see only their own tickets; the support desk sees all. */
@Schema({ collection: 'supportTickets', timestamps: true })
export class SupportTicket {
  @Prop({ type: Types.ObjectId, ref: 'User', required: true, index: true })
  userId!: Types.ObjectId;

  @Prop({ required: true, trim: true, maxlength: 120 })
  subject!: string;

  @Prop({ type: String, enum: TICKET_STATUSES, default: 'OPEN', index: true })
  status!: TicketStatus;

  @Prop({ type: [SupportMessageSchema], default: [] })
  messages!: SupportMessage[];

  /** Set by Mongoose timestamps; declared for typing only (no @Prop). */
  createdAt!: Date;
  updatedAt!: Date;
}

export const SupportTicketSchema = SchemaFactory.createForClass(SupportTicket);
