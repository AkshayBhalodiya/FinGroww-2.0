import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ClientSession, Model, Types } from 'mongoose';
import { UserRole } from '@atp/types';
import { Approval, ApprovalAction, ApprovalDocument } from '../database/schemas/approval.schema';
import { User, UserDocument } from '../database/schemas/user.schema';
import { Subscription, SubscriptionDocument } from '../database/schemas/subscription.schema';
import { AuditService } from '../audit/audit.service';
import type { AuthenticatedUser } from '../common/guards/auth.guards';

const APPROVAL_WINDOW_MS = 72 * 60 * 60 * 1000; // D5
const DAY_MS = 24 * 60 * 60 * 1000;
const ADMIN_ROLES: string[] = [UserRole.ADMIN, UserRole.SUPER_ADMIN];

/** Maker-checker for admin changes (Phase 3 D5). The proposer cannot approve; only a super admin can. */
@Injectable()
export class ApprovalsService {
  constructor(
    @InjectModel(Approval.name) private readonly approvalModel: Model<ApprovalDocument>,
    @InjectModel(User.name) private readonly userModel: Model<UserDocument>,
    @InjectModel(Subscription.name) private readonly subscriptionModel: Model<SubscriptionDocument>,
    private readonly audit: AuditService,
  ) {}

  async propose(
    actor: AuthenticatedUser,
    action: ApprovalAction,
    payload: Record<string, unknown>,
  ): Promise<{ id: string; status: string; expiresAt: Date }> {
    if (!ADMIN_ROLES.includes(actor.role)) {
      throw new ForbiddenException({ code: 'APPROVAL_NOT_PERMITTED', message: 'Admin role required' });
    }
    this.validatePayload(action, payload);
    const doc = await this.approvalModel.create({
      action,
      payload,
      requestedBy: new Types.ObjectId(actor.sub),
      status: 'PENDING',
      expiresAt: new Date(Date.now() + APPROVAL_WINDOW_MS),
    });
    await this.audit.record({
      actorId: actor.sub,
      action: 'APPROVAL_PROPOSED',
      targetType: 'Approval',
      targetId: doc._id.toString(),
      metadata: { action },
    });
    return { id: doc._id.toString(), status: doc.status, expiresAt: doc.expiresAt };
  }

  async approve(actor: AuthenticatedUser, id: string): Promise<{ id: string; status: 'APPLIED' }> {
    if (actor.role !== UserRole.SUPER_ADMIN) {
      throw new ForbiddenException({ code: 'APPROVAL_NOT_PERMITTED', message: 'Super admin role required' });
    }
    const session = await this.approvalModel.db.startSession();
    try {
      await session.withTransaction(async () => {
        const doc = await this.approvalModel.findById(id, null, { session });
        if (!doc) throw new NotFoundException({ code: 'APPROVAL_NOT_FOUND', message: 'Approval not found' });
        if (doc.requestedBy.toString() === actor.sub) {
          throw new ForbiddenException({ code: 'APPROVAL_SELF_REVIEW_FORBIDDEN', message: 'You cannot approve your own request' });
        }
        if (doc.status !== 'PENDING') {
          throw new ConflictException({ code: 'APPROVAL_NOT_PENDING', message: 'Approval is no longer pending' });
        }
        if (doc.expiresAt.getTime() < Date.now()) {
          throw new BadRequestException({ code: 'APPROVAL_EXPIRED', message: 'Approval window of 72 hours has passed' });
        }
        // Claim the request first: a second approver racing this one finds it no longer PENDING.
        const claimed = await this.approvalModel.updateOne(
          { _id: doc._id, status: 'PENDING' },
          { $set: { status: 'APPROVED', reviewedBy: new Types.ObjectId(actor.sub) } },
          { session },
        );
        if (claimed.modifiedCount !== 1) {
          throw new ConflictException({ code: 'APPROVAL_NOT_PENDING', message: 'Approval is no longer pending' });
        }
        await this.apply(doc, session);
        await this.approvalModel.updateOne({ _id: doc._id }, { $set: { status: 'APPLIED' } }, { session });
      });
    } finally {
      await session.endSession();
    }
    await this.audit.record({ actorId: actor.sub, action: 'APPROVAL_APPROVED', targetType: 'Approval', targetId: id });
    return { id, status: 'APPLIED' };
  }

  async reject(actor: AuthenticatedUser, id: string, reason: string): Promise<{ id: string; status: 'REJECTED' }> {
    if (actor.role !== UserRole.SUPER_ADMIN) {
      throw new ForbiddenException({ code: 'APPROVAL_NOT_PERMITTED', message: 'Super admin role required' });
    }
    const doc = await this.approvalModel.findById(id);
    if (!doc) throw new NotFoundException({ code: 'APPROVAL_NOT_FOUND', message: 'Approval not found' });
    if (doc.status !== 'PENDING') {
      throw new ConflictException({ code: 'APPROVAL_NOT_PENDING', message: 'Approval is no longer pending' });
    }
    await this.approvalModel.updateOne(
      { _id: doc._id, status: 'PENDING' },
      { $set: { status: 'REJECTED', reason, reviewedBy: new Types.ObjectId(actor.sub) } },
    );
    await this.audit.record({ actorId: actor.sub, action: 'APPROVAL_REJECTED', targetType: 'Approval', targetId: id, metadata: { reason } });
    return { id, status: 'REJECTED' };
  }

  private validatePayload(action: ApprovalAction, payload: Record<string, unknown>): void {
    const userId = String(payload.userId ?? '');
    if (!Types.ObjectId.isValid(userId)) {
      throw new BadRequestException({ code: 'INVALID_PAYLOAD', message: 'userId must be a valid id' });
    }
    if (action === 'SET_ROLE') {
      if (!ADMIN_ROLES.includes(String(payload.role))) {
        throw new BadRequestException({ code: 'APPROVAL_NOT_REQUIRED', message: 'Only changes to ADMIN or SUPER_ADMIN need approval' });
      }
      return;
    }
    if (!['PREMIUM', 'PRO'].includes(String(payload.planCode)) || !['MONTHLY', 'ANNUAL'].includes(String(payload.billingPeriod))) {
      throw new BadRequestException({ code: 'INVALID_PAYLOAD', message: 'planCode or billingPeriod is invalid' });
    }
  }

  /** The change itself. Runs inside the approval transaction, so the status and the change commit together. */
  private async apply(doc: ApprovalDocument, session: ClientSession): Promise<void> {
    const payload = doc.payload as Record<string, unknown>;
    const userId = new Types.ObjectId(String(payload.userId));
    if (doc.action === 'SET_ROLE') {
      const res = await this.userModel.updateOne({ _id: userId }, { $set: { role: payload.role } }, { session });
      if (res.matchedCount !== 1) throw new NotFoundException({ code: 'USER_NOT_FOUND', message: 'User not found' });
      return;
    }
    const days = payload.billingPeriod === 'ANNUAL' ? 365 : 30;
    await this.subscriptionModel.updateOne(
      { userId },
      {
        $set: {
          planCode: payload.planCode,
          status: 'ACTIVE',
          billingPeriod: payload.billingPeriod,
          validUntil: new Date(Date.now() + days * DAY_MS),
        },
      },
      { session, upsert: true },
    );
  }
}
