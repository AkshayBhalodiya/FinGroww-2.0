import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { SupportTicket, SupportTicketDocument, TicketStatus } from '../database/schemas/support-ticket.schema';
import { CreateTicketDto } from './dto/support.dto';

export interface TicketMessageDto {
  authorRole: 'USER' | 'ADMIN';
  body: string;
  createdAt: string;
}

/** No userId here: the caller already knows whose ticket it is. */
export interface TicketDto {
  id: string;
  subject: string;
  status: TicketStatus;
  messages: TicketMessageDto[];
  createdAt: string;
  updatedAt: string;
}

const notFound = () => new NotFoundException({ code: 'SUPPORT_TICKET_NOT_FOUND', message: 'Support ticket not found' });

@Injectable()
export class SupportService {
  constructor(@InjectModel(SupportTicket.name) private readonly ticketModel: Model<SupportTicketDocument>) {}

  private toDto(doc: SupportTicketDocument): TicketDto {
    const timestamps = doc as unknown as { createdAt: Date; updatedAt: Date };
    return {
      id: doc._id.toString(),
      subject: doc.subject,
      status: doc.status,
      messages: doc.messages.map((m) => ({
        authorRole: m.authorRole,
        body: m.body,
        createdAt: m.createdAt.toISOString(),
      })),
      createdAt: timestamps.createdAt.toISOString(),
      updatedAt: timestamps.updatedAt.toISOString(),
    };
  }

  async createTicket(userId: string, dto: CreateTicketDto): Promise<TicketDto> {
    const doc = await this.ticketModel.create({
      userId: new Types.ObjectId(userId),
      subject: dto.subject.trim(),
      status: 'OPEN',
      messages: [{ authorRole: 'USER', body: dto.body, createdAt: new Date() }],
    });
    return this.toDto(doc);
  }

  async listOwnTickets(userId: string): Promise<TicketDto[]> {
    const docs = await this.ticketModel
      .find({ userId: new Types.ObjectId(userId) })
      .sort({ updatedAt: -1 })
      .limit(50);
    return docs.map((doc) => this.toDto(doc));
  }

  async getOwnTicket(userId: string, id: string): Promise<TicketDto> {
    if (!Types.ObjectId.isValid(id)) throw notFound();
    const doc = await this.ticketModel.findOne({ _id: new Types.ObjectId(id), userId: new Types.ObjectId(userId) });
    if (!doc) throw notFound();
    return this.toDto(doc);
  }

  /** Support desk view: every user's tickets, optionally filtered by status. */
  async listAllTickets(status?: TicketStatus): Promise<TicketDto[]> {
    const filter = status ? { status } : {};
    const docs = await this.ticketModel.find(filter).sort({ updatedAt: -1 }).limit(100);
    return docs.map((doc) => this.toDto(doc));
  }

  async replyAsStaff(staffId: string, id: string, body: string): Promise<TicketDto> {
    if (!Types.ObjectId.isValid(id)) throw notFound();
    const doc = await this.ticketModel.findOneAndUpdate(
      { _id: new Types.ObjectId(id) },
      {
        $push: { messages: { authorRole: 'ADMIN', body, createdAt: new Date(), staffId } },
        $set: { status: 'ANSWERED' },
      },
      { new: true },
    );
    if (!doc) throw notFound();
    return this.toDto(doc);
  }
}
