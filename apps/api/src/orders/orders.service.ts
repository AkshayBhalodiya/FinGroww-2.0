import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ConfigService } from '@nestjs/config';
import { Model, Types } from 'mongoose';
import { randomUUID } from 'crypto';
import {
  BrokerOrderDto,
  OrderPreviewRequest,
  OrderPreviewResponse,
  SubmitBrokerOrderRequest,
} from '@atp/types';
import { BrokerOrder, BrokerOrderDocument } from '../database/schemas/broker-order.schema';
import { BrokersService } from '../brokers/brokers.service';
import { AuditService } from '../audit/audit.service';
import { RealtimeService } from '../realtime/realtime.service';
import { LiveSafetyService } from './live-safety.service';

@Injectable()
export class OrdersService {
  constructor(
    @InjectModel(BrokerOrder.name) private readonly orderModel: Model<BrokerOrderDocument>,
    private readonly brokersService: BrokersService,
    private readonly configService: ConfigService,
    private readonly auditService: AuditService,
    @Optional() private readonly realtime?: RealtimeService,
    @Optional() private readonly safety?: LiveSafetyService,
  ) {}

  isExecutionEnabled(): boolean {
    return this.configService.get<string>('BROKER_EXECUTION_ENABLED', 'false') === 'true';
  }

  async preview(userId: string, dto: OrderPreviewRequest): Promise<OrderPreviewResponse> {
    await this.brokersService.getOwnedConnection(userId, dto.connectionId);
    const enabled = this.isExecutionEnabled();
    const warnings: string[] = [];
    if (!enabled) {
      warnings.push('Live broker execution is disabled by compliance gate (BROKER_EXECUTION_ENABLED=false).');
    }
    const unitPrice = dto.price ?? 0;
    return {
      previewId: `prv_${randomUUID()}`,
      symbol: dto.symbol.toUpperCase().trim(),
      side: dto.side,
      quantity: dto.quantity,
      orderType: dto.orderType,
      estimatedValue: Math.round(unitPrice * dto.quantity * 100) / 100,
      brokerExecutionEnabled: enabled,
      warnings,
    };
  }

  async submit(userId: string, dto: SubmitBrokerOrderRequest, email?: string): Promise<BrokerOrderDto> {
    if (!dto.explicitConfirmation) {
      throw new BadRequestException({
        code: 'EXPLICIT_CONFIRMATION_REQUIRED',
        message: 'Explicit user confirmation is required before submitting any order',
      });
    }

    if (!this.isExecutionEnabled()) {
      await this.auditService.record({
        actorId: userId,
        action: 'BROKER_ORDER_BLOCKED_BY_GATE',
        targetType: 'BrokerOrder',
        metadata: { symbol: dto.symbol, quantity: dto.quantity },
      });
      throw new ForbiddenException({
        code: 'BROKER_EXECUTION_DISABLED',
        message: 'Live broker order execution is disabled until broker, security, and compliance approvals are complete.',
      });
    }

    const conn = await this.brokersService.getOwnedConnection(userId, dto.connectionId);
    const uid = new Types.ObjectId(userId);
    const existing = await this.orderModel.findOne({ userId: uid, idempotencyKey: dto.idempotencyKey });
    if (existing) {
      return {
        id: existing._id.toString(),
        connectionId: existing.connectionId.toString(),
        symbol: existing.symbol,
        side: existing.side,
        quantity: existing.quantity,
        orderType: existing.orderType,
        price: existing.price,
        status: existing.status,
        createdAt: (existing as unknown as { createdAt: Date }).createdAt?.toISOString() ?? new Date().toISOString(),
      };
    }

    const refused = await this.safety?.refusals(userId, dto, { email });
    if (refused?.reasons.length) {
      await this.auditService.record({
        actorId: userId,
        action: 'BROKER_ORDER_BLOCKED_BY_LIMIT',
        targetType: 'BrokerOrder',
        metadata: { symbol: dto.symbol, quantity: dto.quantity, reasons: refused.reasons },
      });
      throw new ForbiddenException({ code: 'LIVE_LIMIT_REFUSED', message: refused.reasons.join('. ') });
    }

    const doc = await this.orderModel.create({
      userId: uid,
      connectionId: conn._id,
      symbol: dto.symbol.toUpperCase().trim(),
      side: dto.side,
      quantity: dto.quantity,
      orderType: dto.orderType,
      price: dto.price,
      idempotencyKey: dto.idempotencyKey,
      explicitConfirmation: true,
      status: 'SUBMITTED',
    });

    await this.auditService.record({
      actorId: userId,
      action: 'BROKER_ORDER_SUBMITTED',
      targetType: 'BrokerOrder',
      targetId: doc._id.toString(),
    });
    this.realtime?.emitToUser(userId, 'broker.order.updated', { id: doc._id.toString(), status: doc.status, symbol: doc.symbol });

    return {
      id: doc._id.toString(),
      connectionId: doc.connectionId.toString(),
      symbol: doc.symbol,
      side: doc.side,
      quantity: doc.quantity,
      orderType: doc.orderType,
      price: doc.price,
      status: doc.status,
      createdAt: (doc as unknown as { createdAt: Date }).createdAt?.toISOString() ?? new Date().toISOString(),
    };
  }

  async getById(userId: string, id: string): Promise<BrokerOrderDto> {
    if (!Types.ObjectId.isValid(id)) {
      throw new NotFoundException({ code: 'ORDER_NOT_FOUND', message: 'Order not found' });
    }
    const doc = await this.orderModel.findOne({ _id: new Types.ObjectId(id), userId: new Types.ObjectId(userId) });
    if (!doc) {
      throw new NotFoundException({ code: 'ORDER_NOT_FOUND', message: 'Order not found' });
    }
    return {
      id: doc._id.toString(),
      connectionId: doc.connectionId.toString(),
      symbol: doc.symbol,
      side: doc.side,
      quantity: doc.quantity,
      orderType: doc.orderType,
      price: doc.price,
      status: doc.status,
      createdAt: (doc as unknown as { createdAt: Date }).createdAt?.toISOString() ?? new Date().toISOString(),
    };
  }

  async cancel(userId: string, id: string): Promise<BrokerOrderDto> {
    if (!Types.ObjectId.isValid(id)) {
      throw new NotFoundException({ code: 'ORDER_NOT_FOUND', message: 'Order not found' });
    }
    const doc = await this.orderModel.findOne({ _id: new Types.ObjectId(id), userId: new Types.ObjectId(userId) });
    if (!doc) {
      throw new NotFoundException({ code: 'ORDER_NOT_FOUND', message: 'Order not found' });
    }
    if (['CANCELLED', 'FILLED', 'REJECTED'].includes(doc.status)) {
      throw new ConflictException({
        code: 'ORDER_NOT_CANCELLABLE',
        message: `Order is already ${doc.status.toLowerCase()} and cannot be cancelled`,
      });
    }
    doc.status = 'CANCELLED';
    await doc.save();
    this.realtime?.emitToUser(userId, 'broker.order.updated', { id, status: doc.status, symbol: doc.symbol });
    return this.getById(userId, id);
  }

  async listBrokerTrades(userId: string): Promise<BrokerOrderDto[]> {
    const docs = await this.orderModel.find({ userId: new Types.ObjectId(userId) }).sort({ createdAt: -1 });
    return docs.map((doc) => ({
      id: doc._id.toString(),
      connectionId: doc.connectionId.toString(),
      symbol: doc.symbol,
      side: doc.side,
      quantity: doc.quantity,
      orderType: doc.orderType,
      price: doc.price,
      status: doc.status,
      createdAt: (doc as unknown as { createdAt: Date }).createdAt?.toISOString() ?? new Date().toISOString(),
    }));
  }
}
