import { NotFoundException } from '@nestjs/common';
import { Types } from 'mongoose';
import { validateSync } from 'class-validator';
import { SupportService } from './support.service';
import { CreateTicketDto, ReplyTicketDto } from './dto/support.dto';

describe('SupportService', () => {
  const userId = new Types.ObjectId();
  const staffId = new Types.ObjectId();
  const ticketModel = { create: jest.fn(), find: jest.fn(), findOne: jest.fn(), findOneAndUpdate: jest.fn() };
  let service: SupportService;

  const stored = (overrides: Record<string, unknown> = {}) => ({
    _id: new Types.ObjectId(),
    userId,
    subject: 'Cannot see my orders',
    status: 'OPEN',
    messages: [{ authorRole: 'USER', body: 'Orders page is empty', createdAt: new Date('2026-12-26T04:00:00Z') }],
    createdAt: new Date('2026-12-26T04:00:00Z'),
    updatedAt: new Date('2026-12-26T04:00:00Z'),
    ...overrides,
  });

  beforeEach(() => {
    jest.clearAllMocks();
    service = new SupportService(ticketModel as never);
  });

  it('creates an OPEN ticket with the first USER message', async () => {
    ticketModel.create.mockResolvedValue(stored());

    const dto = await service.createTicket(userId.toString(), { subject: 'Cannot see my orders', body: 'Orders page is empty' });

    expect(ticketModel.create).toHaveBeenCalledWith(
      expect.objectContaining({ userId, subject: 'Cannot see my orders', status: 'OPEN' }),
    );
    expect(dto.messages).toEqual([
      { authorRole: 'USER', body: 'Orders page is empty', createdAt: '2026-12-26T04:00:00.000Z' },
    ]);
  });

  it('lists only the caller\'s tickets, and the DTO does not expose userId (Review Focus 3)', async () => {
    ticketModel.find.mockReturnValue({ sort: jest.fn(() => ({ limit: jest.fn().mockResolvedValue([stored()]) })) });

    const list = await service.listOwnTickets(userId.toString());

    expect(ticketModel.find).toHaveBeenCalledWith({ userId });
    expect(list).toHaveLength(1);
    expect(list[0]).not.toHaveProperty('userId');
  });

  it('answers 404 for another user\'s ticket, because the lookup is scoped to the caller (Review Focus 3)', async () => {
    ticketModel.findOne.mockResolvedValue(null);

    await expect(service.getOwnTicket(userId.toString(), new Types.ObjectId().toString())).rejects.toBeInstanceOf(NotFoundException);
    expect(ticketModel.findOne).toHaveBeenCalledWith(expect.objectContaining({ userId }));
  });

  it('a staff reply appends an ADMIN message and sets status ANSWERED', async () => {
    const ticketId = new Types.ObjectId();
    ticketModel.findOneAndUpdate.mockResolvedValue(
      stored({ _id: ticketId, status: 'ANSWERED', messages: [{ authorRole: 'ADMIN', body: 'Try refreshing', createdAt: new Date() }] }),
    );

    const dto = await service.replyAsStaff(staffId.toString(), ticketId.toString(), 'Try refreshing');

    expect(ticketModel.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: ticketId },
      {
        $push: { messages: expect.objectContaining({ authorRole: 'ADMIN', body: 'Try refreshing' }) },
        $set: { status: 'ANSWERED' },
      },
      { new: true },
    );
    expect(dto.status).toBe('ANSWERED');
  });

  it('answers 404 when a staff reply targets a ticket that does not exist', async () => {
    ticketModel.findOneAndUpdate.mockResolvedValue(null);

    await expect(service.replyAsStaff(staffId.toString(), new Types.ObjectId().toString(), 'hi')).rejects.toBeInstanceOf(NotFoundException);
  });

  describe('input limits', () => {
    const errorsFor = (dto: object) => validateSync(Object.assign(new (dto.constructor as new () => object)(), dto));

    it('rejects a subject over 120 characters', () => {
      expect(errorsFor(Object.assign(new CreateTicketDto(), { subject: 'x'.repeat(121), body: 'ok' })).length).toBeGreaterThan(0);
    });

    it('rejects a body over 4000 characters, in the create and the reply DTOs', () => {
      expect(errorsFor(Object.assign(new CreateTicketDto(), { subject: 'Valid subject', body: 'x'.repeat(4001) })).length).toBeGreaterThan(0);
      expect(errorsFor(Object.assign(new ReplyTicketDto(), { body: 'x'.repeat(4001) })).length).toBeGreaterThan(0);
    });

    it('accepts a body of exactly 4000 characters', () => {
      expect(errorsFor(Object.assign(new ReplyTicketDto(), { body: 'x'.repeat(4000) }))).toHaveLength(0);
    });
  });
});
