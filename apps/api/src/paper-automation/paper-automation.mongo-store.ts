import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { PaperAccount } from '../database/schemas/paper-account.schema';
import { MarketHoliday } from '../database/schemas/market-holiday.schema';
import { PaperAutomationSettings } from '../database/schemas/paper-automation-settings.schema';
import { PaperSignal } from '../database/schemas/paper-signal.schema';
import { RiskStateRecord } from '../risk/risk-state.schema';
import { RiskState } from '../risk/risk-supervisor';
import { AutomationSettings, NewSignal, PaperAutomationStore, SignalRecord } from './paper-automation.store';

const oid = (id: string) => new Types.ObjectId(id);

@Injectable()
export class MongoPaperAutomationStore implements PaperAutomationStore {
  constructor(
    @InjectModel(PaperSignal.name) private readonly signals: Model<PaperSignal>,
    @InjectModel(PaperAutomationSettings.name) private readonly settings: Model<PaperAutomationSettings>,
    @InjectModel(MarketHoliday.name) private readonly holidays: Model<MarketHoliday>,
    @InjectModel(PaperAccount.name) private readonly accounts: Model<PaperAccount>,
    @InjectModel(RiskStateRecord.name) private readonly risk: Model<RiskStateRecord>,
  ) {}

  private toSettings(doc: { accountId: Types.ObjectId; userId: Types.ObjectId; enabled: boolean; symbols: string[]; quantity: number }): AutomationSettings {
    return { accountId: String(doc.accountId), userId: String(doc.userId), enabled: doc.enabled, symbols: [...doc.symbols], quantity: doc.quantity };
  }

  private toSignal(doc: Record<string, unknown> & { _id: Types.ObjectId }): SignalRecord {
    return {
      id: String(doc._id),
      key: doc.key as string,
      accountId: String(doc.accountId),
      userId: String(doc.userId),
      symbol: doc.symbol as string,
      kind: doc.kind as SignalRecord['kind'],
      status: doc.status as SignalRecord['status'],
      reason: doc.reason as string,
      quantity: doc.quantity as number,
      entry: doc.entry as number,
      stop: doc.stop as number,
      target: doc.target as number,
      highestSinceEntry: doc.highestSinceEntry as number,
      lastPrice: (doc.lastPrice as number | null) ?? null,
      openedAt: doc.openedAt as Date,
      barTime: (doc.barTime as Date | null) ?? null,
      exitReason: (doc.exitReason as string | null) ?? null,
    };
  }

  async listEnabledSettings(): Promise<AutomationSettings[]> {
    const docs = await this.settings.find({ enabled: true }).lean();
    return docs.map((d) => this.toSettings(d));
  }

  async getSettings(accountId: string): Promise<AutomationSettings | null> {
    const doc = await this.settings.findOne({ accountId: oid(accountId) }).lean();
    return doc ? this.toSettings(doc) : null;
  }

  async loadHolidays(): Promise<Set<string>> {
    const docs = await this.holidays.find({}, { date: 1 }).lean();
    return new Set(docs.map((d) => d.date));
  }

  async accountCash(accountId: string): Promise<number | null> {
    const doc = await this.accounts.findById(oid(accountId)).select('cashBalance').lean();
    return doc ? doc.cashBalance : null;
  }

  async getRiskState(userId: string): Promise<RiskState | null> {
    const doc = await this.risk.findOne({ userId: oid(userId) }).lean();
    if (!doc) return null;
    return {
      consecutiveLosses: doc.consecutiveLosses,
      cooldownUntil: doc.cooldownUntil ?? null,
      dayKey: doc.dayKey,
      dayStartCapital: doc.dayStartCapital,
      dayPnl: doc.dayPnl,
      openPositions: doc.openPositions,
    };
  }

  async saveRiskState(userId: string, state: RiskState): Promise<void> {
    await this.risk.updateOne({ userId: oid(userId) }, { $set: state, $setOnInsert: { userId: oid(userId) } }, { upsert: true });
  }

  async openEntries(accountId: string): Promise<SignalRecord[]> {
    const docs = await this.signals.find({ accountId: oid(accountId), kind: 'ENTRY', status: 'OPEN' }).lean();
    return docs.map((d) => this.toSignal(d as unknown as Record<string, unknown> & { _id: Types.ObjectId }));
  }

  async createSignal(signal: NewSignal): Promise<SignalRecord | null> {
    try {
      const doc = await this.signals.create({
        ...signal,
        accountId: oid(signal.accountId),
        userId: oid(signal.userId),
        highestSinceEntry: signal.entry,
        lastPrice: signal.entry,
        exitReason: null,
        label: 'SIMULATED',
      });
      return this.toSignal(doc.toObject() as unknown as Record<string, unknown> & { _id: Types.ObjectId });
    } catch (err) {
      if ((err as { code?: number }).code === 11000) return null;
      throw err;
    }
  }

  async updateSignal(id: string, patch: Partial<SignalRecord>): Promise<void> {
    const { id: _ignored, ...fields } = patch as Partial<SignalRecord> & { id?: string };
    await this.signals.updateOne({ _id: oid(id) }, { $set: fields });
  }
}
