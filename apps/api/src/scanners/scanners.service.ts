import { ForbiddenException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  DataFreshness,
  PresetScreenerDto,
  PresetScreenerRow,
  PresetScreenerRunDto,
  UserRole,
  LogicalOperator,
  ScannerCondition,
  ScannerDefinitionDto,
  ScannerResultItem,
  ScannerRunDto,
} from '@atp/types';
import { ScannerDefinition, ScannerDefinitionDocument } from '../database/schemas/scanner-definition.schema';
import { RealtimeService } from '../realtime/realtime.service';
import { PRESETS, PresetDefinition, UNIVERSE, toRow } from './preset-screeners';
import { computeRow, EodRow } from './eod-screener';
import { DailyCandlesService } from '../market-data/daily-candles.service';
import { ScannerRun, ScannerRunDocument } from '../database/schemas/scanner-run.schema';

const CURATED_SNAPSHOT: ScannerResultItem[] = [
  { symbol: 'RELIANCE', lastPrice: 1298.5, changePercent: 2.15, rsi14: 61.4, volumeRatio: 1.85 },
  { symbol: 'ICICIBANK', lastPrice: 1312.4, changePercent: 1.64, rsi14: 64.2, volumeRatio: 1.42 },
  { symbol: 'TCS', lastPrice: 4185.0, changePercent: 1.22, rsi14: 58.9, volumeRatio: 1.31 },
  { symbol: 'HDFCBANK', lastPrice: 1742.8, changePercent: -0.94, rsi14: 43.2, volumeRatio: 1.15 },
  { symbol: 'SBIN', lastPrice: 824.15, changePercent: -0.68, rsi14: 46.5, volumeRatio: 0.92 },
  { symbol: 'INFY', lastPrice: 1889.3, changePercent: -0.41, rsi14: 49.1, volumeRatio: 1.05 },
];

@Injectable()
export class ScannersService {
  constructor(
    @InjectModel(ScannerDefinition.name) private readonly defModel: Model<ScannerDefinitionDocument>,
    @InjectModel(ScannerRun.name) private readonly runModel: Model<ScannerRunDocument>,
    private readonly daily: DailyCandlesService,
    @Optional() private readonly realtime?: RealtimeService,
  ) {}

  private toDefDto(doc: ScannerDefinitionDocument): ScannerDefinitionDto {
    return {
      id: doc._id.toString(),
      name: doc.name,
      universe: doc.universe,
      operator: doc.operator,
      conditions: doc.conditions,
      version: doc.version,
      createdAt: (doc as unknown as { createdAt: Date }).createdAt?.toISOString() ?? new Date().toISOString(),
    };
  }

  private async getOwnedDef(userId: string, id: string): Promise<ScannerDefinitionDocument> {
    if (!Types.ObjectId.isValid(id)) {
      throw new NotFoundException({ code: 'SCANNER_NOT_FOUND', message: 'Scanner not found' });
    }
    const doc = await this.defModel.findById(id);
    if (!doc) {
      throw new NotFoundException({ code: 'SCANNER_NOT_FOUND', message: 'Scanner not found' });
    }
    if (doc.userId.toString() !== userId) {
      throw new ForbiddenException({ code: 'FORBIDDEN_SCANNER', message: 'Access denied' });
    }
    return doc;
  }

  evaluateConditions(
    snapshot: ScannerResultItem[],
    operator: LogicalOperator,
    conditions: ScannerCondition[],
  ): ScannerResultItem[] {
    if (!conditions || conditions.length === 0) return snapshot;

    const matchCondition = (row: ScannerResultItem, c: ScannerCondition): boolean => {
      const val = row[c.field];
      switch (c.op) {
        case 'GT':
          return val > c.value;
        case 'GTE':
          return val >= c.value;
        case 'LT':
          return val < c.value;
        case 'LTE':
          return val <= c.value;
      }
    };

    return snapshot.filter((row) =>
      operator === LogicalOperator.AND
        ? conditions.every((c) => matchCondition(row, c))
        : conditions.some((c) => matchCondition(row, c)),
    );
  }

  private isPremiumRole(role: UserRole): boolean {
    return [UserRole.PREMIUM, UserRole.PRO, UserRole.ANALYST, UserRole.ADMIN, UserRole.SUPER_ADMIN].includes(role);
  }

  private toPresetDto(def: PresetDefinition, role: UserRole): PresetScreenerDto {
    const available = def.requires === 'DAILY';
    return {
      id: def.id,
      name: def.name,
      group: def.group,
      tier: def.tier,
      description: def.description,
      stockCount: available ? UNIVERSE.length : 0,
      locked: def.tier === 'PREMIUM' && !this.isPremiumRole(role),
      available,
      ...(available ? {} : { reason: 'FUNDAMENTALS_NOT_CONNECTED' }),
    };
  }

  listPresets(role: UserRole): PresetScreenerDto[] {
    return PRESETS.map((p) => this.toPresetDto(p, role));
  }

  async runPreset(id: string, role: UserRole): Promise<PresetScreenerRunDto> {
    const def = PRESETS.find((p) => p.id === id);
    if (!def) {
      throw new NotFoundException({ code: 'PRESET_NOT_FOUND', message: 'Screener not found' });
    }
    const screener = this.toPresetDto(def, role);
    if (screener.locked) {
      throw new ForbiddenException({ code: 'PREMIUM_REQUIRED', message: 'This screener needs a Premium plan' });
    }
    if (!screener.available || !def.matchRow) {
      return { screener, freshness: DataFreshness.STALE, source: 'NONE', asOf: new Date().toISOString(), results: [], skipped: 0 };
    }

    const results: PresetScreenerRow[] = [];
    let skipped = 0;
    let source = 'NONE';
    let label: string | undefined;
    for (let i = 0; i < UNIVERSE.length; i += 25) {
      const batch = UNIVERSE.slice(i, i + 25);
      const dailies = await Promise.all(batch.map((symbol) => this.daily.getDailyBars(symbol, 300)));
      batch.forEach((symbol, idx) => {
        const daily = dailies[idx];
        source = daily.source;
        label = daily.label;
        const row = computeRow(symbol, daily.bars);
        if ('skipped' in row) {
          skipped++;
          return;
        }
        if (def.matchRow!(row as EodRow)) results.push(toRow(row as EodRow, def));
      });
    }
    return {
      screener,
      freshness: DataFreshness.HISTORICAL,
      label,
      source,
      asOf: new Date().toISOString(),
      results,
      skipped,
    };
  }

  async list(userId: string): Promise<ScannerDefinitionDto[]> {
    const docs = await this.defModel.find({ userId: new Types.ObjectId(userId) }).sort({ createdAt: -1 });
    return docs.map((d) => this.toDefDto(d));
  }

  async create(
    userId: string,
    payload: { name: string; universe?: string; operator: LogicalOperator; conditions: ScannerCondition[] },
  ): Promise<ScannerDefinitionDto> {
    const doc = await this.defModel.create({
      userId: new Types.ObjectId(userId),
      name: payload.name.trim(),
      universe: payload.universe ?? 'NSE_CASH',
      operator: payload.operator,
      conditions: payload.conditions,
      version: 1,
    });
    return this.toDefDto(doc);
  }

  async getById(userId: string, id: string): Promise<ScannerDefinitionDto> {
    return this.toDefDto(await this.getOwnedDef(userId, id));
  }

  async update(
    userId: string,
    id: string,
    updates: { name?: string; operator?: LogicalOperator; conditions?: ScannerCondition[] },
  ): Promise<ScannerDefinitionDto> {
    const doc = await this.getOwnedDef(userId, id);
    if (updates.name !== undefined) doc.name = updates.name.trim();
    if (updates.operator !== undefined) doc.operator = updates.operator;
    if (updates.conditions !== undefined) doc.conditions = updates.conditions;
    doc.version += 1;
    await doc.save();
    return this.toDefDto(doc);
  }

  async remove(userId: string, id: string): Promise<{ deleted: boolean }> {
    const doc = await this.getOwnedDef(userId, id);
    await doc.deleteOne();
    return { deleted: true };
  }

  async run(userId: string, id: string): Promise<ScannerRunDto> {
    const def = await this.getOwnedDef(userId, id);
    this.realtime?.emitToUser(userId, 'scanner.run.progress', { scannerId: id, status: 'RUNNING', progress: 0 });
    const results = this.evaluateConditions(CURATED_SNAPSHOT, def.operator, def.conditions);

    const run = await this.runModel.create({
      scannerId: def._id,
      userId: def.userId,
      status: 'COMPLETED',
      freshness: DataFreshness.SIMULATED,
      label: 'SIMULATED',
      source: 'CURATED_MVP_FEED',
      results,
    });

    this.realtime?.emitToUser(userId, 'scanner.run.progress', {
      scannerId: id,
      runId: run._id.toString(),
      status: 'COMPLETED',
      progress: 100,
      matches: results.length,
    });

    return {
      id: run._id.toString(),
      scannerId: def._id.toString(),
      status: run.status,
      freshness: run.freshness,
      source: run.source,
      results: run.results,
      executedAt: (run as unknown as { createdAt: Date }).createdAt?.toISOString() ?? new Date().toISOString(),
    };
  }

  async getRun(userId: string, runId: string): Promise<ScannerRunDto> {
    if (!Types.ObjectId.isValid(runId)) {
      throw new NotFoundException({ code: 'SCANNER_RUN_NOT_FOUND', message: 'Scanner run not found' });
    }
    const run = await this.runModel.findById(runId);
    if (!run || run.userId.toString() !== userId) {
      throw new NotFoundException({ code: 'SCANNER_RUN_NOT_FOUND', message: 'Scanner run not found' });
    }
    return {
      id: run._id.toString(),
      scannerId: run.scannerId.toString(),
      status: run.status,
      freshness: run.freshness,
      source: run.source,
      results: run.results,
      executedAt: (run as unknown as { createdAt: Date }).createdAt?.toISOString() ?? new Date().toISOString(),
    };
  }
}
