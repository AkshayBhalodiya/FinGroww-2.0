import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { AuditLog, AuditLogDocument } from '../database/schemas/audit-log.schema';

export interface RecordAuditParams {
  actorId?: string;
  action: string;
  targetType: string;
  targetId?: string;
  traceId?: string;
  ipAddress?: string;
  metadata?: Record<string, unknown>;
}

@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(
    @InjectModel(AuditLog.name) private readonly auditModel: Model<AuditLogDocument>,
  ) {}

  async record(params: RecordAuditParams): Promise<void> {
    try {
      await this.auditModel.create({
        actorId: params.actorId ? new Types.ObjectId(params.actorId) : undefined,
        action: params.action,
        targetType: params.targetType,
        targetId: params.targetId,
        traceId: params.traceId,
        ipAddress: params.ipAddress,
        metadata: params.metadata,
      });
    } catch (error) {
      this.logger.warn(`Failed to write audit log (${params.action}): ${(error as Error).message}`);
    }
  }
}
