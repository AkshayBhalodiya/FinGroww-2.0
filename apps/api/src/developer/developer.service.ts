import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { createHash, randomBytes } from 'crypto';
import { DeveloperApiKeyDto, TaxPnlReportDto } from '@atp/types';
import { DeveloperApiKey, DeveloperApiKeyDocument } from '../database/schemas/developer-api-key.schema';
import { JournalEntry, JournalEntryDocument } from '../database/schemas/journal-entry.schema';
import { AuditService } from '../audit/audit.service';

@Injectable()
export class DeveloperService {
  constructor(
    @InjectModel(DeveloperApiKey.name) private readonly keyModel: Model<DeveloperApiKeyDocument>,
    @InjectModel(JournalEntry.name) private readonly journalModel: Model<JournalEntryDocument>,
    private readonly auditService: AuditService,
  ) {}

  async createApiKey(
    userId: string,
    name: string,
    scopes: string[],
  ): Promise<{ key: string; record: DeveloperApiKeyDto }> {
    const raw = `atp_live_${randomBytes(24).toString('hex')}`;
    const prefix = raw.slice(0, 14);
    const keyHash = createHash('sha256').update(raw).digest('hex');

    const doc = await this.keyModel.create({
      userId: new Types.ObjectId(userId),
      name: name.trim(),
      prefix,
      keyHash,
      scopes: scopes.length > 0 ? scopes : ['read:market'],
      revoked: false,
    });

    await this.auditService.record({
      actorId: userId,
      action: 'DEVELOPER_API_KEY_CREATED',
      targetType: 'DeveloperApiKey',
      targetId: doc._id.toString(),
    });

    return {
      key: raw,
      record: {
        id: doc._id.toString(),
        name: doc.name,
        prefix: doc.prefix,
        scopes: doc.scopes,
        revoked: doc.revoked,
        createdAt: (doc as unknown as { createdAt: Date }).createdAt?.toISOString() ?? new Date().toISOString(),
      },
    };
  }

  async revokeApiKey(userId: string, id: string): Promise<{ revoked: boolean }> {
    if (!Types.ObjectId.isValid(id)) {
      throw new NotFoundException({ code: 'API_KEY_NOT_FOUND', message: 'API key not found' });
    }
    const doc = await this.keyModel.findOne({ _id: new Types.ObjectId(id), userId: new Types.ObjectId(userId) });
    if (!doc) {
      throw new NotFoundException({ code: 'API_KEY_NOT_FOUND', message: 'API key not found' });
    }
    doc.revoked = true;
    await doc.save();

    await this.auditService.record({
      actorId: userId,
      action: 'DEVELOPER_API_KEY_REVOKED',
      targetType: 'DeveloperApiKey',
      targetId: doc._id.toString(),
    });

    return { revoked: true };
  }

  async getTaxPnlReport(userId: string): Promise<TaxPnlReportDto> {
    const entries = await this.journalModel.find({ userId: new Types.ObjectId(userId) });
    const closed = entries.filter((e) => typeof e.netPnl === 'number');
    const realizedEquityPnl = Math.round((closed.reduce((acc, e) => acc + (e.netPnl ?? 0), 0) + Number.EPSILON) * 100) / 100;
    const totalChargesRecorded = Math.round((entries.reduce((acc, e) => acc + (e.charges ?? 0), 0) + Number.EPSILON) * 100) / 100;

    return {
      financialYear: 'FY 2026-27',
      realizedEquityPnl,
      fnoTurnover: 0,
      totalChargesRecorded,
      assumptions: [
        'Informational export based on user-recorded TradeJournal entries and charges.',
        'Consult a qualified Chartered Accountant before filing tax returns.',
      ],
      generatedAt: new Date().toISOString(),
    };
  }
}
