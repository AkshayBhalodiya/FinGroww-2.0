import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { BrokerCapabilityDto, BrokerConnectionDto } from '@atp/types';
import { BrokerConnection, BrokerConnectionDocument } from '../database/schemas/broker-connection.schema';
import { AuditService } from '../audit/audit.service';

@Injectable()
export class BrokersService {
  constructor(
    @InjectModel(BrokerConnection.name) private readonly connModel: Model<BrokerConnectionDocument>,
    private readonly auditService: AuditService,
  ) {}

  listSupported(): BrokerCapabilityDto[] {
    return [
      { code: 'ZERODHA', name: 'Zerodha Kite', supportsEquity: true, supportsFno: true, supportsHoldingsSync: true, executionApproved: false },
      { code: 'DHAN', name: 'DhanHQ', supportsEquity: true, supportsFno: true, supportsHoldingsSync: true, executionApproved: false },
      { code: 'UPSTOX', name: 'Upstox', supportsEquity: true, supportsFno: true, supportsHoldingsSync: true, executionApproved: false },
      { code: 'ANGEL_ONE', name: 'Angel One SmartAPI', supportsEquity: true, supportsFno: true, supportsHoldingsSync: true, executionApproved: false },
    ];
  }

  private toDto(doc: BrokerConnectionDocument): BrokerConnectionDto {
    return {
      id: doc._id.toString(),
      broker: doc.broker,
      status: doc.status,
      scopes: doc.scopes,
      lastSyncedAt: doc.lastSyncedAt?.toISOString(),
      createdAt: (doc as unknown as { createdAt: Date }).createdAt?.toISOString() ?? new Date().toISOString(),
    };
  }

  async getOwnedConnection(userId: string, id: string): Promise<BrokerConnectionDocument> {
    if (!Types.ObjectId.isValid(id)) {
      throw new NotFoundException({ code: 'CONNECTION_NOT_FOUND', message: 'Broker connection not found' });
    }
    const doc = await this.connModel.findById(id);
    if (!doc) {
      throw new NotFoundException({ code: 'CONNECTION_NOT_FOUND', message: 'Broker connection not found' });
    }
    if (doc.userId.toString() !== userId) {
      throw new ForbiddenException({ code: 'FORBIDDEN_CONNECTION', message: 'Access denied' });
    }
    return doc;
  }

  async connect(
    userId: string,
    broker: string,
    consentAccepted: boolean,
    scopes: string[],
  ): Promise<BrokerConnectionDto> {
    if (!consentAccepted) {
      throw new BadRequestException({
        code: 'CONSENT_REQUIRED',
        message: 'Explicit user consent is required to connect a broker',
      });
    }

    const doc = await this.connModel.create({
      userId: new Types.ObjectId(userId),
      broker: broker.toUpperCase().trim(),
      status: 'CONNECTED',
      scopes: scopes.length > 0 ? scopes : ['READ_HOLDINGS', 'READ_POSITIONS'],
      consentAcceptedAt: new Date(),
      encryptedTokenRef: `vault://pending-oauth-${broker.toLowerCase()}`,
    });

    await this.auditService.record({
      actorId: userId,
      action: 'BROKER_CONNECTED',
      targetType: 'BrokerConnection',
      targetId: doc._id.toString(),
      metadata: { broker: doc.broker, scopes: doc.scopes },
    });

    return this.toDto(doc);
  }

  async listConnections(userId: string): Promise<BrokerConnectionDto[]> {
    const docs = await this.connModel
      .find({ userId: new Types.ObjectId(userId), status: { $ne: 'REVOKED' } })
      .sort({ createdAt: -1 });
    return docs.map((d) => this.toDto(d));
  }

  async disconnect(userId: string, id: string): Promise<{ revoked: boolean }> {
    const doc = await this.getOwnedConnection(userId, id);
    doc.status = 'REVOKED';
    doc.encryptedTokenRef = undefined;
    await doc.save();

    await this.auditService.record({
      actorId: userId,
      action: 'BROKER_DISCONNECTED',
      targetType: 'BrokerConnection',
      targetId: doc._id.toString(),
    });

    return { revoked: true };
  }

  async sync(userId: string, id: string): Promise<BrokerConnectionDto> {
    const doc = await this.getOwnedConnection(userId, id);
    doc.lastSyncedAt = new Date();
    await doc.save();
    return this.toDto(doc);
  }
}
