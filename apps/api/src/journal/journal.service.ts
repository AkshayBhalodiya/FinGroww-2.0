import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { JournalEntryItem, JournalSummary, SetupDirection } from '@atp/types';
import { JournalEntry, JournalEntryDocument } from '../database/schemas/journal-entry.schema';

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

@Injectable()
export class JournalService {
  constructor(
    @InjectModel(JournalEntry.name) private readonly journalModel: Model<JournalEntryDocument>,
  ) {}

  private toItem(doc: JournalEntryDocument): JournalEntryItem {
    return {
      id: doc._id.toString(),
      tradeId: doc.tradeId?.toString(),
      symbol: doc.symbol,
      direction: doc.direction,
      entryPrice: doc.entryPrice,
      exitPrice: doc.exitPrice,
      quantity: doc.quantity,
      charges: doc.charges,
      netPnl: doc.netPnl,
      strategyTag: doc.strategyTag,
      emotionTag: doc.emotionTag,
      mistakeTag: doc.mistakeTag,
      notes: doc.notes,
      createdAt: (doc as unknown as { createdAt: Date }).createdAt?.toISOString() ?? new Date().toISOString(),
    };
  }

  private computeNetPnl(
    direction: SetupDirection,
    entryPrice: number,
    exitPrice: number | undefined,
    quantity: number,
    charges: number,
  ): number | undefined {
    if (exitPrice === undefined) return undefined;
    const gross = direction === SetupDirection.BUY
      ? (exitPrice - entryPrice) * quantity
      : (entryPrice - exitPrice) * quantity;
    return round2(gross - charges);
  }

  private async getOwned(userId: string, id: string): Promise<JournalEntryDocument> {
    if (!Types.ObjectId.isValid(id)) {
      throw new NotFoundException({ code: 'JOURNAL_NOT_FOUND', message: 'Journal entry not found' });
    }
    const doc = await this.journalModel.findById(id);
    if (!doc) {
      throw new NotFoundException({ code: 'JOURNAL_NOT_FOUND', message: 'Journal entry not found' });
    }
    if (doc.userId.toString() !== userId) {
      throw new ForbiddenException({ code: 'FORBIDDEN_JOURNAL', message: 'Access denied' });
    }
    return doc;
  }

  async list(userId: string): Promise<JournalEntryItem[]> {
    const docs = await this.journalModel.find({ userId: new Types.ObjectId(userId) }).sort({ createdAt: -1 });
    return docs.map((d) => this.toItem(d));
  }

  async create(
    userId: string,
    payload: {
      tradeId?: string;
      symbol: string;
      direction: SetupDirection;
      entryPrice: number;
      exitPrice?: number;
      quantity: number;
      charges?: number;
      strategyTag?: string;
      emotionTag?: string;
      mistakeTag?: string;
      notes?: string;
    },
  ): Promise<JournalEntryItem> {
    if (payload.tradeId && Types.ObjectId.isValid(payload.tradeId)) {
      const duplicate = await this.journalModel.findOne({
        userId: new Types.ObjectId(userId),
        tradeId: new Types.ObjectId(payload.tradeId),
      });
      if (duplicate) return this.toItem(duplicate);
    }
    const charges = payload.charges ?? 0;
    const netPnl = this.computeNetPnl(payload.direction, payload.entryPrice, payload.exitPrice, payload.quantity, charges);
    const doc = await this.journalModel.create({
      userId: new Types.ObjectId(userId),
      tradeId: payload.tradeId && Types.ObjectId.isValid(payload.tradeId) ? new Types.ObjectId(payload.tradeId) : undefined,
      symbol: payload.symbol.toUpperCase().trim(),
      direction: payload.direction,
      entryPrice: payload.entryPrice,
      exitPrice: payload.exitPrice,
      quantity: payload.quantity,
      charges,
      netPnl,
      strategyTag: payload.strategyTag,
      emotionTag: payload.emotionTag,
      mistakeTag: payload.mistakeTag,
      notes: payload.notes,
    });
    return this.toItem(doc);
  }

  async getById(userId: string, id: string): Promise<JournalEntryItem> {
    return this.toItem(await this.getOwned(userId, id));
  }

  async update(
    userId: string,
    id: string,
    updates: {
      exitPrice?: number;
      charges?: number;
      strategyTag?: string;
      emotionTag?: string;
      mistakeTag?: string;
      notes?: string;
    },
  ): Promise<JournalEntryItem> {
    const doc = await this.getOwned(userId, id);
    if (updates.exitPrice !== undefined) doc.exitPrice = updates.exitPrice;
    if (updates.charges !== undefined) doc.charges = updates.charges;
    if (updates.strategyTag !== undefined) doc.strategyTag = updates.strategyTag;
    if (updates.emotionTag !== undefined) doc.emotionTag = updates.emotionTag;
    if (updates.mistakeTag !== undefined) doc.mistakeTag = updates.mistakeTag;
    if (updates.notes !== undefined) doc.notes = updates.notes;
    doc.netPnl = this.computeNetPnl(doc.direction, doc.entryPrice, doc.exitPrice, doc.quantity, doc.charges);
    await doc.save();
    return this.toItem(doc);
  }

  async remove(userId: string, id: string): Promise<{ deleted: boolean }> {
    const doc = await this.getOwned(userId, id);
    await doc.deleteOne();
    return { deleted: true };
  }

  async summary(userId: string): Promise<JournalSummary> {
    const docs = await this.journalModel.find({ userId: new Types.ObjectId(userId) });
    const closed = docs.filter((d) => typeof d.netPnl === 'number');
    const wins = closed.filter((d) => (d.netPnl ?? 0) > 0).length;
    const losses = closed.filter((d) => (d.netPnl ?? 0) <= 0).length;
    const totalNetPnl = round2(closed.reduce((acc, d) => acc + (d.netPnl ?? 0), 0));
    const winRatePercent = closed.length > 0 ? round2((wins / closed.length) * 100) : 0;

    return {
      totalEntries: docs.length,
      closedCount: closed.length,
      wins,
      losses,
      winRatePercent,
      totalNetPnl,
      assumptionsNote: 'Net P&L reflects user-recorded entry, exit, quantity, and charges.',
    };
  }

  async closeTrade(
    userId: string,
    id: string,
    exitPrice: number,
    charges?: number,
  ): Promise<JournalEntryItem> {
    const doc = await this.getOwned(userId, id);
    if (doc.exitPrice !== undefined) {
      throw new ConflictException({
        code: 'JOURNAL_TRADE_ALREADY_CLOSED',
        message: 'Journal trade is already closed',
      });
    }
    doc.exitPrice = exitPrice;
    if (charges !== undefined) doc.charges = charges;
    doc.netPnl = this.computeNetPnl(doc.direction, doc.entryPrice, doc.exitPrice, doc.quantity, doc.charges);
    await doc.save();
    return this.toItem(doc);
  }

  async importPaper(
    userId: string,
    payload: {
      paperTradeRef: string;
      symbol: string;
      direction: SetupDirection;
      entryPrice: number;
      exitPrice: number;
      quantity: number;
      charges?: number;
      notes?: string;
    },
  ): Promise<{ imported: boolean; duplicate: boolean; entry: JournalEntryItem }> {
    const uid = new Types.ObjectId(userId);
    const existing = await this.journalModel.findOne({
      userId: uid,
      paperTradeRef: payload.paperTradeRef,
    });
    if (existing) {
      return { imported: false, duplicate: true, entry: this.toItem(existing) };
    }

    const charges = payload.charges ?? 0;
    const netPnl = this.computeNetPnl(payload.direction, payload.entryPrice, payload.exitPrice, payload.quantity, charges);
    const doc = await this.journalModel.create({
      userId: uid,
      symbol: payload.symbol.toUpperCase().trim(),
      direction: payload.direction,
      entryPrice: payload.entryPrice,
      exitPrice: payload.exitPrice,
      quantity: payload.quantity,
      charges,
      netPnl,
      source: 'PAPER',
      paperTradeRef: payload.paperTradeRef,
      notes: payload.notes ?? 'Imported from Paper Trading',
    });
    return { imported: true, duplicate: false, entry: this.toItem(doc) };
  }

  async analytics(userId: string, from?: string, to?: string, source?: 'MANUAL' | 'PAPER') {
    const filter: Record<string, unknown> = { userId: new Types.ObjectId(userId) };
    if (source) filter.source = source;
    if (from || to) {
      const createdAt: Record<string, Date> = {};
      if (from) createdAt.$gte = new Date(from);
      if (to) createdAt.$lte = new Date(to);
      filter.createdAt = createdAt;
    }

    const docs = await this.journalModel.find(filter);
    const closed = docs.filter((d) => typeof d.netPnl === 'number');
    const winList = closed.filter((d) => (d.netPnl ?? 0) > 0);
    const lossList = closed.filter((d) => (d.netPnl ?? 0) <= 0);
    const totalNetPnl = round2(closed.reduce((acc, d) => acc + (d.netPnl ?? 0), 0));
    const winRatePercent = closed.length > 0 ? round2((winList.length / closed.length) * 100) : 0;
    const avgWin = winList.length > 0 ? round2(winList.reduce((a, b) => a + (b.netPnl ?? 0), 0) / winList.length) : 0;
    const avgLoss = lossList.length > 0 ? round2(lossList.reduce((a, b) => a + (b.netPnl ?? 0), 0) / lossList.length) : 0;
    const expectancy =
      closed.length > 0
        ? round2((winRatePercent / 100) * avgWin + (1 - winRatePercent / 100) * avgLoss)
        : 0;

    return {
      sampleSize: closed.length,
      openTrades: docs.length - closed.length,
      wins: winList.length,
      losses: lossList.length,
      winRatePercent,
      totalNetPnl,
      avgWin,
      avgLoss,
      expectancy,
      assumptionsNote: 'Analytics exclude open trades from realized win rate and include recorded fees.',
    };
  }

  async exportCsv(userId: string): Promise<{ filename: string; contentType: string; content: string }> {
    const docs = await this.journalModel.find({ userId: new Types.ObjectId(userId) }).sort({ createdAt: 1 });
    // Neutralise spreadsheet formula injection and quote every field.
    const cell = (v: unknown): string => {
      let t = v === undefined || v === null ? '' : String(v);
      if (/^[=+\-@\t\r]/.test(t)) t = `'${t}`;
      return `"${t.replace(/"/g, '""')}"`;
    };
    const header = ['id', 'date', 'symbol', 'direction', 'entryPrice', 'exitPrice', 'quantity', 'charges', 'netPnl', 'strategyTag', 'emotionTag', 'mistakeTag', 'notes'];
    const rows = docs.map((d) => {
      const item = this.toItem(d);
      return [item.id, item.createdAt, item.symbol, item.direction, item.entryPrice, item.exitPrice, item.quantity, item.charges, (item as unknown as { netPnl?: number }).netPnl, item.strategyTag, item.emotionTag, item.mistakeTag, item.notes]
        .map(cell)
        .join(',');
    });
    return {
      filename: `trade-journal-${new Date().toISOString().slice(0, 10)}.csv`,
      contentType: 'text/csv',
      content: [header.map(cell).join(','), ...rows].join('\n'),
    };
  }
}
