import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { getModelToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import mongoose, { Connection, Model, Types } from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { UserRole } from '@atp/types';
import { Approval, ApprovalSchema } from '../database/schemas/approval.schema';
import { User, UserSchema } from '../database/schemas/user.schema';
import { Subscription, SubscriptionSchema } from '../database/schemas/subscription.schema';
import { AuditService } from '../audit/audit.service';
import { ApprovalsService } from './approvals.service';

jest.setTimeout(180_000);

describe('ApprovalsService (Phase 3 Task 6, D5, replica set)', () => {
  let replSet: MongoMemoryReplSet;
  let conn: Connection;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let approvalModel: Model<any>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let userModel: Model<any>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let subModel: Model<any>;
  const audit = { record: jest.fn() };
  let service: ApprovalsService;

  const superAdmin = (id = new Types.ObjectId().toString()) => ({ sub: id, email: 'sa@example.com', role: UserRole.SUPER_ADMIN, sessionId: 's' });
  const admin = () => ({ sub: new Types.ObjectId().toString(), email: 'a@example.com', role: UserRole.ADMIN, sessionId: 's' });
  let targetId: string;

  beforeAll(async () => {
    replSet = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
    conn = await mongoose.createConnection(replSet.getUri()).asPromise();
    approvalModel = conn.model(Approval.name, ApprovalSchema as never);
    userModel = conn.model(User.name, UserSchema as never);
    subModel = conn.model(Subscription.name, SubscriptionSchema as never);
    await Promise.all([approvalModel.init(), userModel.init(), subModel.init()]);
    const moduleRef = await Test.createTestingModule({
      providers: [
        ApprovalsService,
        { provide: getModelToken(Approval.name), useValue: approvalModel },
        { provide: getModelToken(User.name), useValue: userModel },
        { provide: getModelToken(Subscription.name), useValue: subModel },
        { provide: AuditService, useValue: audit },
      ],
    }).compile();
    service = moduleRef.get(ApprovalsService);
  });

  afterAll(async () => {
    await conn?.close();
    await replSet?.stop();
  });

  beforeEach(async () => {
    jest.clearAllMocks();
    await Promise.all([approvalModel.deleteMany({}), userModel.deleteMany({}), subModel.deleteMany({})]);
    const target = await userModel.create({ email: 'target@example.com', passwordHash: 'x', displayName: 'Target', role: UserRole.FREE });
    targetId = target._id.toString();
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const roleOf = async () => (await userModel.findById(targetId).lean<any>())?.role;

  it('a change proposed by an admin is not applied until a different super admin approves', async () => {
    const proposer = admin();
    const { id } = await service.propose(proposer, 'SET_ROLE', { userId: targetId, role: UserRole.ADMIN });
    expect(await roleOf()).toBe(UserRole.FREE);

    await service.approve(superAdmin(), id);
    expect(await roleOf()).toBe(UserRole.ADMIN);
  });

  it('a super admin cannot approve their own request (APPROVAL_SELF_REVIEW_FORBIDDEN, Review Focus 4)', async () => {
    const me = superAdmin();
    const { id } = await service.propose(me, 'SET_ROLE', { userId: targetId, role: UserRole.SUPER_ADMIN });
    await expect(service.approve(me, id)).rejects.toMatchObject({ response: { code: 'APPROVAL_SELF_REVIEW_FORBIDDEN' } });
    expect(await roleOf()).toBe(UserRole.FREE);
  });

  it('only a super admin can approve; an admin cannot', async () => {
    const { id } = await service.propose(superAdmin(), 'SET_ROLE', { userId: targetId, role: UserRole.ADMIN });
    await expect(service.approve(admin(), id)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('an approval past its 72-hour window cannot be approved (APPROVAL_EXPIRED)', async () => {
    const { id } = await service.propose(superAdmin(), 'SET_ROLE', { userId: targetId, role: UserRole.ADMIN });
    await approvalModel.updateOne({ _id: id }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
    await expect(service.approve(superAdmin(), id)).rejects.toMatchObject({ response: { code: 'APPROVAL_EXPIRED' } });
    expect(await roleOf()).toBe(UserRole.FREE);
  });

  it('a rejection leaves the role unchanged and keeps the reason', async () => {
    const { id } = await service.propose(admin(), 'SET_ROLE', { userId: targetId, role: UserRole.ADMIN });
    await service.reject(superAdmin(), id, 'not needed');
    expect(await roleOf()).toBe(UserRole.FREE);
    const stored = await approvalModel.findById(id).lean<any>();
    expect(stored?.status).toBe('REJECTED');
    expect(stored?.reason).toBe('not needed');
  });

  it('a role change to a non-admin role does not go through approvals', async () => {
    await expect(service.propose(admin(), 'SET_ROLE', { userId: targetId, role: UserRole.FREE })).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('a manual subscription grant is applied on approval', async () => {
    const { id } = await service.propose(admin(), 'GRANT_SUBSCRIPTION', { userId: targetId, planCode: 'PREMIUM', billingPeriod: 'MONTHLY' });
    await service.approve(superAdmin(), id);
    const sub = await subModel.findOne({ userId: new Types.ObjectId(targetId) }).lean<any>();
    expect(sub?.planCode).toBe('PREMIUM');
    expect(sub?.status).toBe('ACTIVE');
  });

  it('every step writes an audit record', async () => {
    const { id } = await service.propose(admin(), 'SET_ROLE', { userId: targetId, role: UserRole.ADMIN });
    await service.approve(superAdmin(), id);
    const actions = audit.record.mock.calls.map((c) => c[0].action);
    expect(actions).toEqual(expect.arrayContaining(['APPROVAL_PROPOSED', 'APPROVAL_APPROVED']));
  });
});
