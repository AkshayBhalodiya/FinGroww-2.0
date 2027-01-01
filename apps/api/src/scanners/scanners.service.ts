import { LongTermPickDto, LongTermPicksDto, LongTermRecordDto } from '@atp/types';
import { LongTermRecord, LongTermRecordDocument } from '../database/schemas/long-term-record.schema';
import { round2 } from '../strategy/indicators';
import { longTermMetrics } from './long-term';
import { CapBandsService } from './cap-bands';
import { FNO_UNIVERSE, sectorForSymbol } from '../market-overview/fno-universe';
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
  rsi,
} from '@atp/types';
import { ScannerDefinition, ScannerDefinitionDocument } from '../database/schemas/scanner-definition.schema';
import { RealtimeService } from '../realtime/realtime.service';
import { PRESETS, PresetDefinition, UNIVERSE, toRow } from './preset-screeners';
import { computeRow, EodRow } from './eod-screener';
import { DailyCandlesService } from '../market-data/daily-candles.service';
import { ScannerRun, ScannerRunDocument } from '../database/schemas/scanner-run.schema';

@Injectable()
export class ScannersService {
  constructor(
    @InjectModel(ScannerDefinition.name) private readonly defModel: Model<ScannerDefinitionDocument>,
    @InjectModel(ScannerRun.name) private readonly runModel: Model<ScannerRunDocument>,
    private readonly daily: DailyCandlesService,
    @Optional() private readonly realtime?: RealtimeService,
    @Optional() private readonly capBands?: CapBandsService,
    @Optional() @InjectModel(LongTermRecord.name) private readonly record?: Model<LongTermRecordDocument>,
  ) {}

  private toDefDto(doc: ScannerDefinitionDocument): ScannerDefinitionDto {
    return {
      id: doc._id.toString(),
      name: doc.name,
      universe: doc.universe,
      operator: doc.operator,
      conditions: doc.conditions,
      version: doc.version,
      alertEnabled: Boolean(doc.alertEnabled),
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

  /** One row per F&O stock from stored daily bars. Symbols with too little or suspect history are left out. */
  async marketRows(): Promise<{ rows: ScannerResultItem[]; source: string; label?: string }> {
    const rows: ScannerResultItem[] = [];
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
        const strength = rsi(daily.bars.map((bar) => bar.close)).at(-1);
        if ('skipped' in row || row.volumeRatio === null || strength === null || strength === undefined) return;
        rows.push({
          symbol: row.symbol,
          lastPrice: row.close,
          changePercent: row.changePercent,
          rsi14: Math.round(strength * 100) / 100,
          volumeRatio: Math.round(row.volumeRatio * 100) / 100,
        });
      });
    }
    return { rows, source, label };
  }

  private longTerm?: { at: number; result: Promise<LongTermPicksDto> };

  /** F&O stocks ranked on up to three years of daily prices. The same list for everyone, so it is kept for an hour. */
  longTermPicks(): Promise<LongTermPicksDto> {
    if (this.longTerm && Date.now() - this.longTerm.at < 3_600_000) return this.longTerm.result;
    const result = this.scanLongTerm();
    this.longTerm = { at: Date.now(), result };
    // A failed or empty scan must not be served for the next hour.
    result.then((r) => { if (r.picks.length === 0) this.longTerm = undefined; }, () => { this.longTerm = undefined; });
    return result;
  }

  /** Keeps the day's ten best ranked stocks at their closing price, once. Called after the close. */
  async recordLongTermPicks(day: string): Promise<void> {
    if (!this.record || (await this.record.exists({ day }))) return;
    // Scanned afresh: the hour-old list may have been made before the close.
    const { picks } = await this.scanLongTerm();
    const top = picks.slice(0, 10).map((p) => ({ day, symbol: p.symbol, name: p.name, price: p.lastPrice, score: p.score, zone: p.zone }));
    if (top.length) await this.record.insertMany(top);
  }

  /** Past picks, newest day first, each against today's price. */
  async longTermRecord(): Promise<LongTermRecordDto[]> {
    const rows = (await this.record?.find().sort({ day: -1, score: -1 }).limit(300)) ?? [];
    if (rows.length === 0) return [];
    const now = new Map((await this.longTermPicks()).picks.map((p) => [p.symbol, p.lastPrice]));
    return rows.map(({ day, symbol, name, score, price }) => {
      const priceNow = now.get(symbol) ?? null;
      return { day, symbol, name, score, price, priceNow, changePercent: priceNow === null ? null : round2((priceNow / price - 1) * 100) };
    });
  }

  private async scanLongTerm(): Promise<LongTermPicksDto> {
    const picks: LongTermPickDto[] = [];
    const bandOf = await this.capBands?.load();
    let source = 'NONE';
    let label: string | undefined;
    for (let i = 0; i < FNO_UNIVERSE.length; i += 25) {
      const batch = FNO_UNIVERSE.slice(i, i + 25);
      const dailies = await Promise.all(batch.map((stock) => this.daily.getDailyBars(stock.symbol, 750)));
      batch.forEach((stock, idx) => {
        const daily = dailies[idx];
        const metrics = longTermMetrics(daily.bars);
        if (!metrics) return;
        source = daily.source;
        label = daily.label;
        picks.push({ symbol: stock.symbol, name: stock.name, sector: sectorForSymbol(stock.symbol), nifty50: stock.indices.includes('NIFTY50'), capBand: bandOf?.(stock.symbol) ?? null, ...metrics });
      });
    }
    picks.sort((a, b) => b.score - a.score || b.return1y - a.return1y);
    return { asOf: new Date().toISOString(), source, label, picks, skipped: FNO_UNIVERSE.length - picks.length };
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
    updates: { name?: string; operator?: LogicalOperator; conditions?: ScannerCondition[]; alertEnabled?: boolean },
  ): Promise<ScannerDefinitionDto> {
    const doc = await this.getOwnedDef(userId, id);
    if (updates.name !== undefined) doc.name = updates.name.trim();
    if (updates.operator !== undefined) doc.operator = updates.operator;
    if (updates.conditions !== undefined) doc.conditions = updates.conditions;
    if (updates.alertEnabled !== undefined) doc.alertEnabled = updates.alertEnabled;
    // New conditions start a fresh comparison, so their first matches are reported.
    if (updates.conditions !== undefined || updates.operator !== undefined) doc.lastMatches = [];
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
    const market = await this.marketRows();
    const results = this.evaluateConditions(market.rows, def.operator, def.conditions);

    const run = await this.runModel.create({
      scannerId: def._id,
      userId: def.userId,
      status: 'COMPLETED',
      freshness: DataFreshness.HISTORICAL,
      label: market.label,
      source: market.source,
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
