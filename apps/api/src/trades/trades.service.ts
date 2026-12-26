import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { InstrumentType, SetupDirection, TradeItem, TradeMode, TradeStatus } from '@atp/types';
import { Trade, TradeDocument } from '../database/schemas/trade.schema';
import { TradeEvent, TradeEventDocument } from '../database/schemas/trade-event.schema';

@Injectable()
export class TradesService {
  constructor(
    @InjectModel(Trade.name) private readonly tradeModel: Model<TradeDocument>,
    @InjectModel(TradeEvent.name) private readonly tradeEventModel: Model<TradeEventDocument>,
  ) {}

  private toTradeItem(doc: TradeDocument): TradeItem {
    return {
      id: doc._id.toString(),
      symbol: doc.symbol,
      instrumentType: doc.instrumentType,
      direction: doc.direction,
      mode: doc.mode,
      status: doc.status,
      plannedEntry: doc.plannedEntry,
      actualEntry: doc.actualEntry,
      stopLoss: doc.stopLoss,
      targets: doc.targets,
      quantity: doc.quantity,
      exitPrice: doc.exitPrice,
      realizedPnl: doc.realizedPnl,
      notes: doc.notes,
      setupId: doc.setupId?.toString(),
      brokerOrderPlaced: false,
      createdAt: (doc as unknown as { createdAt: Date }).createdAt?.toISOString() ?? new Date().toISOString(),
    };
  }

  async list(userId: string, status?: TradeStatus): Promise<TradeItem[]> {
    const filter: Record<string, unknown> = { userId: new Types.ObjectId(userId) };
    if (status) filter.status = status;
    const docs = await this.tradeModel.find(filter).sort({ createdAt: -1 });
    return docs.map((d) => this.toTradeItem(d));
  }

  async create(
    userId: string,
    payload: {
      symbol: string;
      instrumentType: InstrumentType;
      direction: SetupDirection;
      mode: TradeMode;
      plannedEntry: number;
      stopLoss: number;
      targets: number[];
      quantity: number;
      notes?: string;
      setupId?: string;
    },
  ): Promise<TradeItem> {
    const uid = new Types.ObjectId(userId);
    const doc = await this.tradeModel.create({
      userId: uid,
      setupId: payload.setupId ? new Types.ObjectId(payload.setupId) : undefined,
      symbol: payload.symbol.toUpperCase().trim(),
      instrumentType: payload.instrumentType,
      direction: payload.direction,
      mode: payload.mode === TradeMode.LIVE_MANUAL ? TradeMode.TRACKING : payload.mode,
      status: TradeStatus.ACTIVE,
      plannedEntry: payload.plannedEntry,
      actualEntry: payload.plannedEntry,
      stopLoss: payload.stopLoss,
      targets: payload.targets,
      quantity: payload.quantity,
      notes: payload.notes,
      brokerOrderPlaced: false,
    });

    await this.tradeEventModel.create({
      tradeId: doc._id,
      userId: uid,
      eventType: 'TRADE_CREATED',
      payload: {
        mode: doc.mode,
        plannedEntry: doc.plannedEntry,
        quantity: doc.quantity,
      },
    });

    return this.toTradeItem(doc);
  }

  private async getOwnedTrade(userId: string, id: string): Promise<TradeDocument> {
    if (!Types.ObjectId.isValid(id)) {
      throw new NotFoundException({ code: 'TRADE_NOT_FOUND', message: 'Trade not found' });
    }
    const doc = await this.tradeModel.findById(id);
    if (!doc) {
      throw new NotFoundException({ code: 'TRADE_NOT_FOUND', message: 'Trade not found' });
    }
    if (doc.userId.toString() !== userId) {
      throw new ForbiddenException({ code: 'FORBIDDEN_TRADE', message: 'Access denied to this trade' });
    }
    return doc;
  }

  async getById(userId: string, id: string): Promise<TradeItem> {
    const doc = await this.getOwnedTrade(userId, id);
    return this.toTradeItem(doc);
  }

  async update(
    userId: string,
    id: string,
    updates: { stopLoss?: number; targets?: number[]; notes?: string },
  ): Promise<TradeItem> {
    const doc = await this.getOwnedTrade(userId, id);
    if (updates.stopLoss !== undefined) doc.stopLoss = updates.stopLoss;
    if (updates.targets !== undefined) doc.targets = updates.targets;
    if (updates.notes !== undefined) doc.notes = updates.notes;
    await doc.save();

    await this.tradeEventModel.create({
      tradeId: doc._id,
      userId: doc.userId,
      eventType: 'TRADE_UPDATED',
      payload: updates,
    });

    return this.toTradeItem(doc);
  }

  async recordEvent(
    userId: string,
    id: string,
    eventType: string,
    payload: Record<string, unknown>,
  ): Promise<{ recorded: boolean }> {
    const doc = await this.getOwnedTrade(userId, id);
    await this.tradeEventModel.create({
      tradeId: doc._id,
      userId: doc.userId,
      eventType,
      payload,
    });
    return { recorded: true };
  }

  async close(
    userId: string,
    id: string,
    exitPrice: number,
    exitReason?: string,
  ): Promise<TradeItem> {
    const doc = await this.getOwnedTrade(userId, id);
    const entry = doc.actualEntry ?? doc.plannedEntry;
    const diff = doc.direction === SetupDirection.BUY ? exitPrice - entry : entry - exitPrice;
    const realizedPnl = Math.round((diff * doc.quantity + Number.EPSILON) * 100) / 100;

    doc.exitPrice = exitPrice;
    doc.realizedPnl = realizedPnl;
    doc.status = TradeStatus.CLOSED;
    await doc.save();

    await this.tradeEventModel.create({
      tradeId: doc._id,
      userId: doc.userId,
      eventType: 'TRADE_CLOSED',
      payload: { exitPrice, realizedPnl, exitReason },
    });

    return this.toTradeItem(doc);
  }
}
