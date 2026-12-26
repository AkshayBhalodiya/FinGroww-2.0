import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { WatchlistDto } from '@atp/types';
import { Watchlist, WatchlistDocument } from '../database/schemas/watchlist.schema';

@Injectable()
export class WatchlistsService {
  constructor(
    @InjectModel(Watchlist.name) private readonly watchlistModel: Model<WatchlistDocument>,
  ) {}

  private toDto(doc: WatchlistDocument): WatchlistDto {
    return {
      id: doc._id.toString(),
      name: doc.name,
      items: (doc.items ?? []).map((item) => ({
        id: (item as unknown as { _id: Types.ObjectId })._id.toString(),
        symbol: item.symbol,
        exchange: item.exchange,
        notes: item.notes,
        addedAt: item.addedAt?.toISOString() ?? new Date().toISOString(),
      })),
      createdAt: (doc as unknown as { createdAt: Date }).createdAt?.toISOString() ?? new Date().toISOString(),
    };
  }

  private async getOwned(userId: string, id: string): Promise<WatchlistDocument> {
    if (!Types.ObjectId.isValid(id)) {
      throw new NotFoundException({ code: 'WATCHLIST_NOT_FOUND', message: 'Watchlist not found' });
    }
    const doc = await this.watchlistModel.findById(id);
    if (!doc) {
      throw new NotFoundException({ code: 'WATCHLIST_NOT_FOUND', message: 'Watchlist not found' });
    }
    if (doc.userId.toString() !== userId) {
      throw new ForbiddenException({ code: 'FORBIDDEN_WATCHLIST', message: 'Access denied' });
    }
    return doc;
  }

  async list(userId: string): Promise<WatchlistDto[]> {
    const docs = await this.watchlistModel.find({ userId: new Types.ObjectId(userId) }).sort({ createdAt: 1 });
    return docs.map((d) => this.toDto(d));
  }

  async create(userId: string, name: string): Promise<WatchlistDto> {
    const doc = await this.watchlistModel.create({
      userId: new Types.ObjectId(userId),
      name: name.trim(),
      items: [],
    });
    return this.toDto(doc);
  }

  async getById(userId: string, id: string): Promise<WatchlistDto> {
    return this.toDto(await this.getOwned(userId, id));
  }

  async rename(userId: string, id: string, name: string): Promise<WatchlistDto> {
    const doc = await this.getOwned(userId, id);
    doc.name = name.trim();
    await doc.save();
    return this.toDto(doc);
  }

  async remove(userId: string, id: string): Promise<{ deleted: boolean }> {
    const doc = await this.getOwned(userId, id);
    await doc.deleteOne();
    return { deleted: true };
  }

  async addItem(
    userId: string,
    id: string,
    payload: { symbol: string; exchange?: string; notes?: string },
  ): Promise<WatchlistDto> {
    const doc = await this.getOwned(userId, id);
    const normalized = payload.symbol.toUpperCase().trim();
    const exists = doc.items.some((i) => i.symbol === normalized);
    if (!exists) {
      doc.items.push({
        symbol: normalized,
        exchange: payload.exchange ?? 'NSE',
        notes: payload.notes,
        addedAt: new Date(),
      });
      await doc.save();
    }
    return this.toDto(doc);
  }

  async removeItem(userId: string, id: string, itemId: string): Promise<WatchlistDto> {
    const doc = await this.getOwned(userId, id);
    doc.items = doc.items.filter(
      (i) => (i as unknown as { _id: Types.ObjectId })._id.toString() !== itemId,
    );
    await doc.save();
    return this.toDto(doc);
  }
}
