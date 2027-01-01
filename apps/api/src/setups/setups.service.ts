import { isLiveChain, ComeBackScanDto, reportCard, ReportCardRow, ZthScanRowDto } from '@atp/types';
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  OnModuleInit,
  Optional, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { MARKET_DATA_PROVIDER, MarketDataProvider } from '../market-data/market-data.provider';
import { buildDeterministicSignalKey, validateMarketCandles } from '../market-data/candle-validator';
import { FNO_UNIVERSE } from '../market-overview/fno-universe';
import { BreakoutStrategyService } from '../strategy/breakout-strategy.service';
import { computeAtr, computeEma, round2 } from '../strategy/indicators';
import { computeMacd, computeRsi } from '../strategy/indicators-extended';
import { evaluateRadarGates } from '../strategy/radar-gates';
import { RadarRejection, RadarRejectionDocument } from '../database/schemas/radar-rejection.schema';
import { buildRejectionReport, istDay, RejectionRecord, ReplayBar, ReplayedRejection, replayRejection } from './rejection-replay';
import { CandidateCheck, PrecomputedSetup, ScanBar, ScanMode, verifyCandidate } from './verify-candidate';
import { detectMarketRegime, TrendRegime } from '../strategy/market-regime.engine';
import { OhlcvBar } from '../strategy/indicators';
import { HistoricalBacktestReport, runHistoricalBacktest, SignalEvaluatorFn } from '../strategy/historical-backtest.engine';
import { OptionsService } from '../options/options.service';
import { analyzeIndexOptionContract } from '../options/options-analysis.engine';
import { RiskService } from '../risk/risk.service';
import {
  AccuracyBucket,
  ApplySetupRequest,
  ApplySetupResponse,
  CandleInterval,
  DataFreshness,
  InstrumentType,
  IntradayBacktestTrade,
  OptionType,
  SetupCategory,
  SetupDirection,
  SetupItem,
  SetupOutcomeItem,
  SetupOutcomeStatus,
  SetupPerformanceReportDto,
  SetupStatus,
  TradeItem,
  TradeStatus,
} from '@atp/types';
import { evaluateSetup, Lifecycle } from './setup-lifecycle';
import { evaluateComeBack } from './comeback';
import { afternoonBreakout, wallReversal } from './zth-modules';
import { ZthScan, ZthScanDocument } from '../database/schemas/zth-scan.schema';
import { ScanRun, ScanRunDocument } from '../database/schemas/scan-run.schema';
import { Notification, NotificationDocument } from '../database/schemas/notification.schema';
import { MessagingService } from '../messaging/messaging.service';
import { Setup, SetupDocument } from '../database/schemas/setup.schema';
import { SetupEvent, SetupEventDocument } from '../database/schemas/setup-event.schema';
import { AppliedSetup, AppliedSetupDocument } from '../database/schemas/applied-setup.schema';
import {
  UserSetupPreference,
  UserSetupPreferenceDocument,
} from '../database/schemas/user-setup-preference.schema';
import { TradesService } from '../trades/trades.service';

/** The scanner's own refusals; the desks' are kept apart, per owner. */
type ScannerRejection = RejectionRecord & { service: RadarRejection['service'] };

const SCANNER_SOURCE = 'LIVE_STRATEGY_SCANNER';
const OPEN_STATUSES = [SetupStatus.ACTIVE, SetupStatus.TRIGGERED];
const NOT_CONFIRMED = 'A newer scan no longer confirms this setup';
const DAY_MS = 86_400_000;
const COMEBACK_INDICES = [
  { underlying: 'NIFTY', step: 50, minRange: 50, lotSize: 65 },
  { underlying: 'BANKNIFTY', step: 100, minRange: 100, lotSize: 30 },
];
/** Rationale lines that quote a calculated option price. */
const OPTION_PRICE_LINE = /^(Estimated Option Reference|Option Contract \(|Option Risk Plan)/;
const REPORT_CARD_DAYS = 183;
const HISTORY_DAYS = 30;
/** The free feed keeps about 60 days of 15-minute bars. */
const MAX_INTRADAY_DAYS = 59;

@Injectable()
export class SetupsService implements OnModuleInit {
  constructor(
    @InjectModel(Setup.name) private readonly setupModel: Model<SetupDocument>,
    @InjectModel(SetupEvent.name) private readonly setupEventModel: Model<SetupEventDocument>,
    @InjectModel(AppliedSetup.name) private readonly appliedModel: Model<AppliedSetupDocument>,
    @InjectModel(UserSetupPreference.name) private readonly prefModel: Model<UserSetupPreferenceDocument>,
    private readonly tradesService: TradesService,
    @Optional() @Inject(MARKET_DATA_PROVIDER) private readonly marketData?: MarketDataProvider,
    @Optional() private readonly strategy?: BreakoutStrategyService,
    @Optional() private readonly optionsService?: OptionsService,
    @Optional() private readonly riskService?: RiskService,
    @Optional() @InjectModel(Notification.name) private readonly notifications?: Model<NotificationDocument>,
    @Optional() private readonly messaging?: MessagingService,
    @Optional() @InjectModel(RadarRejection.name) private readonly rejectionModel?: Model<RadarRejectionDocument>,
    @Optional() @InjectModel(ZthScan.name) private readonly zthScanModel?: Model<ZthScanDocument>,
    @Optional() @InjectModel(ScanRun.name) private readonly scanRunModel?: Model<ScanRunDocument>,
  ) {}

  private readonly logger = new Logger(SetupsService.name);

  /** The last thirty scans, newest last. */
  async recentScans(): Promise<Array<{ at: Date; scanned: number; found: number; rejected: number }>> {
    const rows = (await this.scanRunModel?.find().sort({ at: -1 }).limit(30)) ?? [];
    return rows.reverse().map(({ at, scanned, found, rejected }) => ({ at, scanned, found, rejected }));
  }

  private readonly signalAuditLog: Array<{
    signalKey: string | null;
    symbol: string;
    category: string;
    action: 'ACCEPTED' | 'UPDATED' | 'REJECTED';
    reason: string;
    timestamp: string;
  }> = [];

  getSignalAuditLog(limit = 100) {
    return this.signalAuditLog.slice(-limit);
  }

  async getRadarMonitor() {
    const activeCount = await this.setupModel.countDocuments({ status: { $in: OPEN_STATUSES } });
    const logs = this.signalAuditLog.slice(-200).reverse();
    const accepted = logs.filter((l) => l.action === 'ACCEPTED' || l.action === 'UPDATED').length;
    const rejectedLogs = logs.filter((l) => l.action === 'REJECTED');
    const gateCounts = new Map<string, number>();
    for (const r of rejectedLogs) {
      const gate = r.reason.split(':')[0].trim() || 'OTHER';
      gateCounts.set(gate, (gateCounts.get(gate) ?? 0) + 1);
    }
    return {
      universeSize: FNO_UNIVERSE.length,
      activeSetups: activeCount,
      accepted,
      rejected: rejectedLogs.length,
      gateBreakdown: [...gateCounts.entries()].map(([gate, count]) => ({ gate, count })).sort((a, b) => b.count - a.count),
      recentAudit: logs.slice(0, 60),
      timestamp: new Date().toISOString(),
    };
  }

  /** Replays the setups the scanner refused over the last `days` days. */
  async rejectionReport(days = 30, now = new Date(), deskRows?: (since: Date) => Promise<ReplayedRejection[]>) {
    const span = Math.min(180, Math.max(1, Math.floor(days) || 30));
    const since = new Date(now.getTime() - span * 86_400_000);
    const stored = this.rejectionModel
      ? await this.rejectionModel.find({ rejectedAt: { $gte: since } }).sort({ rejectedAt: -1 }).limit(500)
      : [];

    const symbols = [...new Set(stored.map((r) => r.symbol))];
    const barsBySymbol = new Map<string, ReplayBar[]>();
    for (let i = 0; i < symbols.length && this.marketData; i += 20) {
      await Promise.all(
        symbols.slice(i, i + 20).map(async (symbol) => {
          const bars = await this.marketData!.getCandles(symbol, '1d', since, now).catch(() => null);
          barsBySymbol.set(symbol, (bars ?? []).filter((b) => this.isBarClosed(b.time, '1d', now.getTime())));
        }),
      );
    }

    const replayed = stored.map((r) => {
      const record: RejectionRecord = {
        symbol: r.symbol,
        service: r.service,
        gate: r.gate,
        reason: r.reason,
        direction: r.direction,
        entry: r.entry,
        stop: r.stop,
        target: r.target,
        rejectedAt: r.rejectedAt,
      };
      return { ...record, ...replayRejection(record, barsBySymbol.get(r.symbol) ?? []) };
    });

    const rows = [...replayed, ...((await deskRows?.(since)) ?? [])].sort((a, b) => b.rejectedAt.getTime() - a.rejectedAt.getTime());

    return {
      days: span,
      ...buildRejectionReport(rows),
      items: rows.map(({ rejectedAt, exitAt, ...row }) => ({
        ...row,
        at: rejectedAt.toISOString(),
        exitAt: exitAt?.toISOString() ?? null,
      })),
      timestamp: now.toISOString(),
    };
  }

  private async saveRejections(rejections: ScannerRejection[]) {
    if (!this.rejectionModel || !rejections.length) return;
    await this.rejectionModel
      .bulkWrite(
        rejections.map((r) => {
          const key = `${r.symbol}|${r.service}|${istDay(r.rejectedAt)}`;
          return { updateOne: { filter: { key }, update: { $setOnInsert: { key, ...r } }, upsert: true } };
        }),
      )
      .catch((error) => this.logger.warn(`Could not store scanner rejections: ${error}`));
  }

  private recordAudit(entry: {
    signalKey: string | null;
    symbol: string;
    category: string;
    action: 'ACCEPTED' | 'UPDATED' | 'REJECTED';
    reason: string;
  }) {
    this.signalAuditLog.push({ ...entry, timestamp: new Date().toISOString() });
    if (this.signalAuditLog.length > 500) {
      this.signalAuditLog.splice(0, this.signalAuditLog.length - 500);
    }
  }

  async onModuleInit(): Promise<void> {
    const count = await this.setupModel.estimatedDocumentCount();
    if (count > 0) return;

    const validUntil = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    const now = new Date();

    const seed = [
      {
        symbol: 'RELIANCE',
        instrumentType: InstrumentType.EQUITY,
        category: SetupCategory.STOCKS,
        direction: SetupDirection.BUY,
        strategyType: 'VWAP Pullback & Volume Expansion',
        timeframe: '15m',
        entryZone: { min: 1292, max: 1300 },
        stopLoss: 1278,
        targets: [1318, 1335, 1352],
        riskReward: 2.0,
        score: 84,
        scoreComponents: { trend: 22, momentum: 21, volume: 22, structure: 19 },
        rationale: [
          'Price reclaimed intraday VWAP with 1.8x relative volume',
          'Higher-low structure intact on 15m and 1h timeframes',
          'RSI (14) holding above 58 without overbought divergence',
        ],
        invalidationCondition: '15m candle close below 1278 invalidates setup',
        status: SetupStatus.ACTIVE,
        freshness: DataFreshness.DELAYED,
        source: 'CURATED_MVP_FEED',
        validUntil,
        ruleVersion: 'v1.0.0',
        publishedAt: now,
      },
      {
        symbol: 'ICICIBANK',
        instrumentType: InstrumentType.EQUITY,
        category: SetupCategory.SWING,
        direction: SetupDirection.BUY,
        strategyType: '20-EMA Swing Breakout',
        timeframe: '1D',
        entryZone: { min: 1305, max: 1316 },
        stopLoss: 1276,
        targets: [1355, 1388],
        riskReward: 2.1,
        score: 81,
        scoreComponents: { trend: 23, momentum: 19, volume: 20, structure: 19 },
        rationale: [
          'Daily close above multi-week horizontal resistance at 1304',
          '20-EMA & 50-EMA bullish alignment on daily chart',
          'Banking sector relative strength positive vs NIFTY',
        ],
        invalidationCondition: 'Daily close below 1276 invalidates swing thesis',
        status: SetupStatus.ACTIVE,
        freshness: DataFreshness.DELAYED,
        source: 'CURATED_MVP_FEED',
        validUntil,
        ruleVersion: 'v1.0.0',
        publishedAt: now,
      },
      {
        symbol: 'NIFTY 24500 CE',
        instrumentType: InstrumentType.OPTIDX,
        category: SetupCategory.INDEX_OPTIONS,
        direction: SetupDirection.BUY,
        strategyType: 'Index Momentum Call',
        timeframe: '15m',
        entryZone: { min: 138, max: 146 },
        stopLoss: 115,
        targets: [178, 205],
        riskReward: 1.9,
        score: 78,
        scoreComponents: { trend: 21, oiContext: 20, ivContext: 18, liquidity: 19 },
        rationale: [
          'Spot NIFTY holding above 24,450 pivot with Put OI buildup at 24,400',
          'ATM IV percentile at 32% (no extreme premium crush risk)',
          'Tight bid/ask spread and high contract liquidity',
        ],
        invalidationCondition: 'Option close below 115 or spot NIFTY breaking below 24,380',
        legs: [
          {
            symbol: 'NIFTY 24500 CE',
            optionType: OptionType.CE,
            strike: 24500,
            expiry: '2026-12-31',
            side: SetupDirection.BUY,
            indicativePremium: 142,
            lotSize: 75,
          },
        ],
        status: SetupStatus.ACTIVE,
        freshness: DataFreshness.DELAYED,
        source: 'CURATED_MVP_FEED',
        validUntil,
        ruleVersion: 'v1.0.0',
        publishedAt: now,
      },
    ];

    // Idempotent seed: concurrent instances can never create the same card twice.
    await this.setupModel.bulkWrite(
      seed.map((doc) => ({
        updateOne: {
          filter: {
            symbol: doc.symbol,
            direction: doc.direction,
            strategyType: doc.strategyType,
            category: doc.category,
            ruleVersion: doc.ruleVersion,
            source: doc.source,
          },
          update: { $setOnInsert: doc as never },
          upsert: true,
        },
      })),
    );
  }

  /** One card per instrument + direction + strategy + category + rule version (PRD: no duplicate cards). */
  private dedupeCards<T extends { symbol: string; direction: string; strategyType: string; category: string; ruleVersion: string }>(
    items: T[],
  ): T[] {
    const seen = new Set<string>();
    return items.filter((i) => {
      const key = [i.symbol, i.direction, i.strategyType, i.category, i.ruleVersion].join('|');
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  private toSetupItem(doc: SetupDocument): SetupItem {
    return {
      id: doc._id.toString(),
      symbol: doc.symbol,
      instrumentType: doc.instrumentType,
      category: doc.category,
      direction: doc.direction,
      strategyType: doc.strategyType,
      timeframe: doc.timeframe,
      entryZone: doc.entryZone,
      stopLoss: doc.stopLoss,
      targets: doc.targets,
      riskReward: doc.riskReward,
      score: doc.score,
      scoreComponents: doc.scoreComponents,
      rationale: (doc.rationale ?? []).filter((line) => !OPTION_PRICE_LINE.test(line)),
      invalidationCondition: doc.invalidationCondition,
      // No market option price is connected, so a calculated premium is never shown as one.
      legs: doc.legs?.map(({ indicativePremium: _estimate, ...leg }) => leg),
      status: doc.status,
      statusReason: doc.statusReason,
      activatedAt: doc.activatedAt?.toISOString(),
      closedAt: doc.closedAt?.toISOString(),
      freshness: doc.freshness,
      source: doc.source,
      validUntil: doc.validUntil.toISOString(),
      ruleVersion: doc.ruleVersion,
      createdAt: (doc as unknown as { createdAt: Date }).createdAt?.toISOString() ?? new Date().toISOString(),
    };
  }

  async list(
    filters: { category?: SetupCategory; direction?: SetupDirection; status?: SetupStatus },
    userId?: string,
  ): Promise<SetupItem[]> {
    const query: Record<string, unknown> = {
      status: filters.status ?? { $in: OPEN_STATUSES },
      validUntil: { $gt: new Date() },
    };
    if (userId) {
      const dismissed = await this.prefModel
        .find({ userId: new Types.ObjectId(userId), state: 'DISMISSED' })
        .select('setupId');
      if (dismissed.length > 0) query._id = { $nin: dismissed.map((d) => d.setupId) };
    }
    if (filters.category === SetupCategory.STOCK_OPTIONS) {
      query.$or = [
        { category: SetupCategory.STOCK_OPTIONS },
        { instrumentType: InstrumentType.EQUITY, 'legs.0': { $exists: true } },
      ];
    } else if (filters.category) {
      query.category = filters.category;
    }
    if (filters.direction) query.direction = filters.direction;

    const docs = await this.setupModel.find(query).sort({ score: -1, publishedAt: -1 });
    return this.dedupeCards(docs.map((d) => this.toSetupItem(d)));
  }

  async getById(id: string): Promise<SetupItem> {
    if (!Types.ObjectId.isValid(id)) {
      throw new NotFoundException({ code: 'SETUP_NOT_FOUND', message: 'Setup not found' });
    }
    const doc = await this.setupModel.findById(id);
    if (!doc) {
      throw new NotFoundException({ code: 'SETUP_NOT_FOUND', message: 'Setup not found' });
    }
    return this.toSetupItem(doc);
  }

  async explanation(id: string): Promise<{
    setupId: string;
    facts: string[];
    riskFlags: string[];
    dataAsOf: string;
    explanationStatus: 'READY';
    modelVersion: 'rule-based:v1';
  }> {
    const setup = await this.setupModel.findById(id);
    if (!Types.ObjectId.isValid(id) || !setup) {
      throw new NotFoundException({ code: 'SETUP_NOT_FOUND', message: 'Setup not found' });
    }
    const stale = setup.freshness === 'STALE';
    return {
      setupId: setup._id.toString(),
      facts: [...setup.rationale],
      riskFlags: stale ? ['STALE_DATA'] : ['NOT_INVESTMENT_ADVICE'],
      dataAsOf: (setup as unknown as { updatedAt?: Date }).updatedAt?.toISOString()
        ?? new Date().toISOString(),
      explanationStatus: 'READY',
      modelVersion: 'rule-based:v1',
    };
  }

  async applySetup(
    userId: string,
    setupId: string,
    dto: ApplySetupRequest,
  ): Promise<ApplySetupResponse> {
    if (!dto.userAcknowledgedRisk) {
      throw new BadRequestException({
        code: 'RISK_ACKNOWLEDGEMENT_REQUIRED',
        message: 'You must acknowledge risk parameters before applying a setup',
      });
    }

    if (!Types.ObjectId.isValid(setupId)) {
      throw new NotFoundException({ code: 'SETUP_NOT_FOUND', message: 'Setup not found' });
    }

    const uid = new Types.ObjectId(userId);
    const existingApplied = await this.appliedModel.findOne({
      userId: uid,
      idempotencyKey: dto.idempotencyKey,
    });
    if (existingApplied) {
      const matches =
        existingApplied.setupId.toString() === setupId &&
        existingApplied.mode === dto.mode &&
        existingApplied.quantity === dto.quantity &&
        existingApplied.userAcknowledgedRisk === dto.userAcknowledgedRisk;
      if (!matches) {
        throw new ConflictException({
          code: 'SETUP_APPLY_IDEMPOTENCY_CONFLICT',
          message: 'Idempotency key was already used with a different setup application',
        });
      }
      return {
        appliedSetupId: existingApplied._id.toString(),
        tradeId: existingApplied.tradeId.toString(),
        mode: existingApplied.mode,
        brokerOrderPlaced: false,
        status: TradeStatus.ACTIVE,
      };
    }

    const setup = await this.setupModel.findById(setupId);
    if (!setup) {
      throw new NotFoundException({ code: 'SETUP_NOT_FOUND', message: 'Setup not found' });
    }
    if (!OPEN_STATUSES.includes(setup.status) || setup.validUntil <= new Date()) {
      throw new BadRequestException({
        code: 'SETUP_NOT_APPLICABLE',
        message: 'Expired or invalidated setups cannot be applied',
      });
    }
    if (setup.freshness === 'STALE' || setup.freshness === 'HISTORICAL') {
      throw new BadRequestException({
        code: 'SETUP_DATA_NOT_FRESH',
        message: 'Fresh data is required before a setup can be applied',
      });
    }

    if (this.riskService) {
      const [exposure, settings] = await Promise.all([
        this.riskService.getExposure(userId),
        this.riskService.getSettings(userId),
      ]);
      if (exposure.openPositions >= exposure.maxOpenPositions) {
        throw new BadRequestException({
          code: 'RISK_LIMIT_MAX_POSITIONS',
          message: `CapitalGuard block: open positions (${exposure.openPositions}) reached your max limit (${exposure.maxOpenPositions}).`,
        });
      }
      const refEntry = (setup.entryZone.min + setup.entryZone.max) / 2;
      const riskPerUnit = Math.abs(refEntry - setup.stopLoss);
      const tradeRisk = riskPerUnit * dto.quantity;
      const maxTradeRisk = (settings.capital * settings.riskPerTradePercent) / 100;
      if (settings.capital > 0 && maxTradeRisk > 0 && tradeRisk > maxTradeRisk) {
        throw new BadRequestException({
          code: 'RISK_LIMIT_PER_TRADE',
          message: `CapitalGuard block: trade risk (₹${Math.round(tradeRisk)}) exceeds per-trade risk budget (₹${Math.round(maxTradeRisk)} = ${settings.riskPerTradePercent}% of ₹${settings.capital}).`,
        });
      }
      if (settings.capital > 0 && refEntry * dto.quantity > settings.capital) {
        throw new BadRequestException({
          code: 'RISK_LIMIT_CAPITAL',
          message: `CapitalGuard block: position value (₹${Math.round(refEntry * dto.quantity)}) exceeds allocated capital (₹${settings.capital}).`,
        });
      }
    }

    const plannedEntry = Math.round(((setup.entryZone.min + setup.entryZone.max) / 2) * 100) / 100;
    const trade = await this.tradesService.create(userId, {
      symbol: setup.symbol,
      instrumentType: setup.instrumentType,
      direction: setup.direction,
      mode: dto.mode,
      plannedEntry,
      stopLoss: setup.stopLoss,
      targets: setup.targets,
      quantity: dto.quantity,
      setupId: setup._id.toString(),
      notes: `Applied from AI Trade Desk (${setup.strategyType})`,
    });

    const applied = await this.appliedModel.create({
      userId: uid,
      setupId: setup._id,
      tradeId: new Types.ObjectId(trade.id),
      mode: dto.mode,
      quantity: dto.quantity,
      userAcknowledgedRisk: dto.userAcknowledgedRisk,
      idempotencyKey: dto.idempotencyKey,
      preferenceState: 'APPLIED',
    });

    await this.setupEventModel.create({
      setupId: setup._id,
      fromStatus: setup.status,
      toStatus: setup.status,
      reason: 'USER_APPLIED_TO_TRADE_DESK',
      actor: userId,
    });

    return {
      appliedSetupId: applied._id.toString(),
      tradeId: trade.id,
      mode: dto.mode,
      brokerOrderPlaced: false,
      status: trade.status,
    };
  }

  private async setPreference(userId: string, setupId: string, state: 'SAVED' | 'DISMISSED'): Promise<void> {
    await this.getById(setupId);
    await this.prefModel.findOneAndUpdate(
      { userId: new Types.ObjectId(userId), setupId: new Types.ObjectId(setupId) },
      { $set: { state } },
      { upsert: true },
    );
    const setup = await this.setupModel.findById(setupId).select('status');
    await this.setupEventModel.create({
      setupId: new Types.ObjectId(setupId),
      fromStatus: setup?.status ?? SetupStatus.ACTIVE,
      toStatus: setup?.status ?? SetupStatus.ACTIVE,
      reason: state === 'SAVED' ? 'USER_SAVED' : 'USER_DISMISSED',
      actor: userId,
    });
  }

  async saveSetup(userId: string, setupId: string): Promise<{ saved: boolean }> {
    await this.setPreference(userId, setupId, 'SAVED');
    return { saved: true };
  }

  async dismissSetup(userId: string, setupId: string): Promise<{ dismissed: boolean }> {
    await this.setPreference(userId, setupId, 'DISMISSED');
    return { dismissed: true };
  }

  async listSaved(userId: string): Promise<SetupItem[]> {
    const prefs = await this.prefModel.find({ userId: new Types.ObjectId(userId), state: 'SAVED' });
    if (prefs.length === 0) return [];
    const docs = await this.setupModel.find({ _id: { $in: prefs.map((p) => p.setupId) } }).sort({ publishedAt: -1 });
    return docs.map((d) => this.toSetupItem(d));
  }

  getMyTradeDesk(userId: string): Promise<TradeItem[]> {
    return this.tradesService.list(userId);
  }

  /** Activated setups still running, then those that hit their target, failed or expired in the last 30 days. */
  async history(now = new Date()): Promise<SetupItem[]> {
    const docs = await this.setupModel
      .find({
        source: SCANNER_SOURCE,
        $or: [{ status: SetupStatus.TRIGGERED }, { closedAt: { $gte: new Date(now.getTime() - HISTORY_DAYS * DAY_MS) } }],
      })
      .sort({ closedAt: -1, activatedAt: -1 })
      .limit(200);
    return docs.map((d) => this.toSetupItem(d));
  }

  /** Six months of decided scanner setups, by month and strategy. */
  async reportCard(now = new Date()): Promise<ReportCardRow[]> {
    const docs = await this.setupModel.find(
      {
        source: SCANNER_SOURCE,
        status: { $in: [SetupStatus.TARGET_1_REACHED, SetupStatus.STOP_REACHED] },
        closedAt: { $gte: new Date(now.getTime() - REPORT_CARD_DAYS * DAY_MS) },
      },
      { strategyType: 1, status: 1, closedAt: 1 },
    );
    return reportCard(docs.map((d) => ({ strategy: d.strategyType, status: d.status, closedAt: d.closedAt as Date })));
  }

  /** Checks every open scanner setup against the prices since it was published and moves the finished ones. */
  async monitorSetups(now = new Date()): Promise<number> {
    if (!this.marketData) return 0;
    const open = await this.setupModel.find({ source: SCANNER_SOURCE, status: { $in: OPEN_STATUSES } });
    const symbolOf = (d: SetupDocument) => d.symbol.split(' ')[0].toUpperCase();
    const createdAt = (d: SetupDocument) => (d as unknown as { createdAt: Date }).createdAt;
    const symbols = [...new Set(open.map(symbolOf))];
    let changed = 0;

    for (let i = 0; i < symbols.length; i += 10) {
      await Promise.all(
        symbols.slice(i, i + 10).map(async (symbol) => {
          const docs = open.filter((d) => symbolOf(d) === symbol);
          const oldest = Math.min(...docs.map((d) => createdAt(d).getTime()));
          const from = new Date(Math.max(oldest, now.getTime() - MAX_INTRADAY_DAYS * DAY_MS));
          const bars = await this.marketData!.getCandles(symbol, '15m', from, now).catch(() => null);
          // Without prices nothing is judged: an outage must not fail or expire a setup.
          if (!bars || bars.length === 0) return;
          for (const doc of docs) {
            const next = evaluateSetup(
              {
                direction: doc.direction,
                category: doc.category,
                entryZone: doc.entryZone,
                stopLoss: doc.stopLoss,
                targets: doc.targets,
                createdAt: createdAt(doc),
                validUntil: doc.validUntil,
              },
              bars,
              now,
            );
            if (next.status === doc.status) continue;
            const { reason, ...fields } = next;
            const res = await this.setupModel.updateOne(
              { _id: doc._id, status: doc.status },
              { $set: { ...fields, ...(reason && { statusReason: reason }) } },
            );
            if (res.modifiedCount === 0) continue;
            changed += 1;
            await this.setupEventModel
              .create({ setupId: doc._id, fromStatus: doc.status, toStatus: next.status, reason: reason ?? 'Price entered the entry zone', actor: 'SETUP_MONITOR' })
              .catch(() => undefined);
            await this.alertSavers(doc, next);
          }
        }),
      );
    }
    return changed;
  }

  /** In-app and channel alerts for the people who saved this setup. A failure never stops the monitor. */
  private async alertSavers(doc: SetupDocument, next: Lifecycle): Promise<void> {
    if (!this.notifications) return;
    const titles: Partial<Record<SetupStatus, string>> = {
      [SetupStatus.TRIGGERED]: 'activated',
      [SetupStatus.STOP_REACHED]: 'failed',
      [SetupStatus.INVALIDATED]: 'failed',
      [SetupStatus.TARGET_1_REACHED]: 'hit its target',
    };
    const what = titles[next.status];
    if (!what) return;
    const title = `${doc.symbol} setup ${what}`;
    const message = next.reason ?? `Price entered the entry zone ₹${doc.entryZone.min} to ₹${doc.entryZone.max}`;
    try {
      const savers = await this.prefModel.find({ setupId: doc._id, state: 'SAVED' });
      for (const { userId } of savers) {
        await this.notifications.create({ userId, title, message, read: false, category: 'SIGNALS' });
        await this.messaging?.notify(String(userId), title, message, 'SIGNALS');
      }
    } catch (err) {
      this.logger.warn(`Setup alert failed: ${(err as Error).message}`);
    }
  }

  /** Session-aware bar closure check (IST) so forming intra-day bars are never marked closed. */
  private isBarClosed(barTime: Date, interval: '1d' | '15m', nowMs = Date.now()): boolean {
    if (interval === '15m') {
      return nowMs >= barTime.getTime() + 15 * 60_000;
    }
    const istOffset = 5.5 * 60 * 60_000;
    const barIst = new Date(barTime.getTime() + istOffset);
    const nowIst = new Date(nowMs + istOffset);
    const barDay = barIst.toISOString().slice(0, 10);
    const nowDay = nowIst.toISOString().slice(0, 10);
    if (barDay < nowDay) return true;
    if (barDay > nowDay) return false;
    const mins = nowIst.getUTCHours() * 60 + nowIst.getUTCMinutes();
    return mins >= 15 * 60 + 30;
  }

  private verifyCandidateHistory(
    mappedBars: ScanBar[],
    symbol: string,
    mode: ScanMode,
    precomputedEval?: PrecomputedSetup,
  ): CandidateCheck {
    return verifyCandidate(this.strategy!, mappedBars, symbol, mode, precomputedEval);
  }

  async scanLiveSetups(): Promise<{
    scanned: number;
    candidatesFound: number;
    rejectedLowProb: number;
    found: number;
    buyCount: number;
    sellCount: number;
    swingCount: number;
  }> {
    if (!this.marketData || !this.strategy) {
      return { scanned: 0, candidatesFound: 0, rejectedLowProb: 0, found: 0, buyCount: 0, sellCount: 0, swingCount: 0 };
    }
    const to = new Date();
    const from = new Date(to.getTime() - 120 * 24 * 60 * 60_000);

    // Detect NIFTY/BANKNIFTY market index regime first so stock setups adjust confidence for market alignment
    let marketIndexRegime: TrendRegime | undefined;
    for (const idxSym of ['NIFTY', 'BANKNIFTY']) {
      const idxBars = await this.marketData.getCandles(idxSym, '1d', from, to).catch(() => null);
      if (idxBars && idxBars.length >= 52) {
        const mappedIdx = idxBars
          .map((b) => ({
            openTime: b.time.toISOString(),
            open: b.open,
            high: b.high,
            low: b.low,
            close: b.close,
            volume: b.volume,
            isClosed: this.isBarClosed(b.time, '1d', to.getTime()),
          }))
          .filter((b) => b.isClosed);
        const reg = detectMarketRegime(mappedIdx);
        if (reg) {
          marketIndexRegime = reg.trendRegime;
          break;
        }
      }
    }

    const stockCandidates: Array<NonNullable<ReturnType<BreakoutStrategyService['evaluateDirectionalSetup']>>> = [];
    const swingCandidates: Array<NonNullable<ReturnType<BreakoutStrategyService['evaluateSwingSetup']>>> = [];
    const positionalCandidates: Array<NonNullable<ReturnType<BreakoutStrategyService['evaluatePositionalSetup']>>> = [];
    let scanned = 0;
    let candidatesFound = 0;
    let rejectedLowProb = 0;
    const refused: ScannerRejection[] = [];
    const keepRefused = (
      symbol: string,
      service: RadarRejection['service'],
      gate: string,
      reason: string,
      setup: {
        direction: string;
        entryZone: { min: number; max: number };
        stopLoss: number;
        targets: number[];
        explanation?: { entryPrice?: number | null };
      },
    ) => {
      refused.push({
        symbol,
        service,
        gate,
        reason,
        direction: setup.direction === 'SELL' ? 'SELL' : 'BUY',
        entry: setup.explanation?.entryPrice ?? (setup.entryZone.min + setup.entryZone.max) / 2,
        stop: setup.stopLoss,
        target: setup.targets[0],
        rejectedAt: to,
      });
    };

    for (let i = 0; i < FNO_UNIVERSE.length; i += 20) {
      const batch = FNO_UNIVERSE.slice(i, i + 20);
      const barsList = await Promise.all(
        batch.map((s) => this.marketData!.getCandles(s.symbol, '1d', from, to).catch(() => null)),
      );
      batch.forEach((stock, idx) => {
        const bars = barsList[idx];
        const validation = validateMarketCandles(bars, {
          interval: '1d',
          minBars: 52,
          nowMs: to.getTime(),
          isBarClosedFn: (t, iv, nowMs) => this.isBarClosed(t, iv, nowMs),
        });
        if (!validation.valid) {
          this.recordAudit({
            signalKey: null,
            symbol: stock.symbol,
            category: 'FEED_VALIDATION',
            action: 'REJECTED',
            reason: validation.reason ?? 'INVALID_FEED',
          });
          return;
        }
        scanned += 1;
        const mappedBars = validation.candles;
        const latestBarIso = validation.latestBarTime?.toISOString() ?? to.toISOString();
        const evalResult = this.strategy!.evaluateDirectionalSetup(mappedBars, stock.symbol, undefined, {
          indexTrendRegime: marketIndexRegime,
        });
        if (evalResult) {
          const last20 = mappedBars.slice(-20);
          const recentHigh20 = last20.length ? Math.max(...last20.map((b) => b.high)) : evalResult.entryZone.max;
          const recentLow20 = last20.length ? Math.min(...last20.map((b) => b.low)) : evalResult.entryZone.min;
          const lastBar = mappedBars[mappedBars.length - 1];
          const closes = mappedBars.map((b) => b.close);
          const ema20Val = computeEma(closes, 20) ?? lastBar.close;
          const atr14Val = computeAtr(mappedBars, 14) ?? lastBar.close * 0.01;
          const rsiArr = computeRsi(closes, 14);
          const rsi14Val = rsiArr[rsiArr.length - 1] ?? 55;
          const histArr = computeMacd(closes).hist;
          const macdVal = histArr[histArr.length - 1] ?? 0;
          const gateRes = evaluateRadarGates({
            direction: evalResult.direction,
            price: evalResult.explanation?.entryPrice ?? lastBar.close,
            ema20: ema20Val,
            atr: atr14Val,
            rsi: rsi14Val,
            macdHist: macdVal,
            target1: evalResult.targets[0] ?? lastBar.close,
            stopLoss: evalResult.stopLoss,
            recentHigh20,
            recentLow20,
            lastBarRange: lastBar ? lastBar.high - lastBar.low : 0,
          });
          if (!gateRes.passed) {
            rejectedLowProb += 1;
            this.recordAudit({
              signalKey: null,
              symbol: stock.symbol,
              category: SetupCategory.STOCKS,
              action: 'REJECTED',
              reason: `${gateRes.gate}: ${gateRes.reason}`,
            });
            keepRefused(stock.symbol, 'DIRECTIONAL', String(gateRes.gate), String(gateRes.reason), evalResult);
          } else {
            candidatesFound += 1;
            const check = this.verifyCandidateHistory(mappedBars, stock.symbol, 'DIRECTIONAL', evalResult);
            if (check.passed) {
              const note =
                check.status === 'VERIFIED'
                  ? `2-Bar Confirmed · Historical check: ${check.winRate}% (${check.wins}W/${check.losses}L on prior bars)`
                  : `2-Bar Confirmed · INSUFFICIENT_EVIDENCE (${check.wins}W/${check.losses}L prior resolved bars; rule score ${evalResult.score}/100)`;
              evalResult.rationale = [note, ...evalResult.rationale];
              stockCandidates.push(Object.assign(evalResult, { barCloseTimeIso: latestBarIso }));
            } else {
              rejectedLowProb += 1;
              this.recordAudit({
                signalKey: null,
                symbol: stock.symbol,
                category: SetupCategory.STOCKS,
                action: 'REJECTED',
                reason: check.report?.reason ?? 'LOW_PROBABILITY_BACKTEST',
              });
              keepRefused(stock.symbol, 'DIRECTIONAL', 'HISTORY_CHECK', check.report?.reason ?? 'LOW_PROBABILITY_BACKTEST', evalResult);
            }
          }
        }
        const swingResult = this.strategy!.evaluateSwingSetup(mappedBars, stock.symbol, {
          indexTrendRegime: marketIndexRegime,
        });
        if (swingResult) {
          candidatesFound += 1;
          const check = this.verifyCandidateHistory(mappedBars, stock.symbol, 'SWING', swingResult);
          if (check.passed) {
            const note =
              check.status === 'VERIFIED'
                ? `2-Bar Swing Confirmed · Historical check: ${check.winRate}% (${check.wins}W/${check.losses}L on prior bars)`
                : `2-Bar Swing Confirmed · INSUFFICIENT_EVIDENCE (${check.wins}W/${check.losses}L prior resolved bars; rule score ${swingResult.score}/100)`;
            swingResult.rationale = [note, ...swingResult.rationale];
            swingCandidates.push(Object.assign(swingResult, { barCloseTimeIso: latestBarIso }));
          } else {
            rejectedLowProb += 1;
            this.recordAudit({
              signalKey: null,
              symbol: stock.symbol,
              category: SetupCategory.SWING,
              action: 'REJECTED',
              reason: check.report?.reason ?? 'LOW_PROBABILITY_SWING',
            });
            keepRefused(stock.symbol, 'SWING', 'HISTORY_CHECK', check.report?.reason ?? 'LOW_PROBABILITY_SWING', swingResult);
          }
        }
        const posResult = this.strategy!.evaluatePositionalSetup(mappedBars, stock.symbol, {
          indexTrendRegime: marketIndexRegime,
        });
        if (posResult) {
          candidatesFound += 1;
          const check = this.verifyCandidateHistory(mappedBars, stock.symbol, 'POSITIONAL', posResult);
          if (check.passed) {
            const note =
              check.status === 'VERIFIED'
                ? `2-Bar Positional Confirmed · Historical check: ${check.winRate}% (${check.wins}W/${check.losses}L on prior bars)`
                : `2-Bar Positional Confirmed · INSUFFICIENT_EVIDENCE (${check.wins}W/${check.losses}L prior resolved bars; rule score ${posResult.score}/100)`;
            posResult.rationale = [note, ...posResult.rationale];
            positionalCandidates.push(Object.assign(posResult, { barCloseTimeIso: latestBarIso }));
          } else {
            rejectedLowProb += 1;
            this.recordAudit({
              signalKey: null,
              symbol: stock.symbol,
              category: SetupCategory.POSITIONAL,
              action: 'REJECTED',
              reason: check.report?.reason ?? 'LOW_PROBABILITY_POSITIONAL',
            });
            keepRefused(stock.symbol, 'POSITIONAL', 'HISTORY_CHECK', check.report?.reason ?? 'LOW_PROBABILITY_POSITIONAL', posResult);
          }
        }
      });
    }

    await this.saveRejections(refused);

    const topStocks = stockCandidates.sort((a, b) => b.score - a.score).slice(0, 30);
    const topSwings = swingCandidates.sort((a, b) => b.score - a.score).slice(0, 30);
    const topPositional = positionalCandidates.sort((a, b) => b.score - a.score).slice(0, 15);

    // Validate NIFTY & BANKNIFTY index candidates and resolve real option chain contracts when available
    const indexCandidates: Array<
      | NonNullable<ReturnType<BreakoutStrategyService['evaluateDirectionalSetup']>>
      | NonNullable<ReturnType<BreakoutStrategyService['evaluateSwingSetup']>>
    > = [];
    for (const idxSym of ['NIFTY', 'BANKNIFTY']) {
      const bars = await this.marketData.getCandles(idxSym, '1d', from, to).catch(() => null);
      if (bars && bars.length >= 52) {
        const mapped = bars.map((b) => ({
          openTime: b.time.toISOString(),
          open: b.open,
          high: b.high,
          low: b.low,
          close: b.close,
          volume: b.volume,
          isClosed: this.isBarClosed(b.time, '1d', to.getTime()),
        }));
        const dirRes = this.strategy.evaluateDirectionalSetup(mapped, idxSym);
        const swingRes = dirRes ? null : this.strategy.evaluateSwingSetup(mapped, idxSym);
        const res = dirRes ?? swingRes;
        if (res) {
          candidatesFound += 1;
          const idxMode = dirRes ? 'DIRECTIONAL' : 'SWING';
          const check = this.verifyCandidateHistory(mapped, idxSym, idxMode, res);
          if (!check.passed) {
            rejectedLowProb += 1;
            keepRefused(idxSym, idxMode, 'HISTORY_CHECK', check.report?.reason ?? 'LOW_PROBABILITY', res);
            continue;
          }
          const verifyNote =
            check.status === 'VERIFIED'
              ? `2-Bar Index Confirmed · Historical check: ${check.winRate}% (${check.wins}W/${check.losses}L)`
              : `2-Bar Index Confirmed · INSUFFICIENT_EVIDENCE (${check.wins}W/${check.losses}L; score ${res.score}/100)`;
          res.rationale = [verifyNote, ...res.rationale];
          if (!this.optionsService) {
            rejectedLowProb += 1;
            continue;
          }
          const chain = await this.optionsService.getLiveOrSimulatedChain(idxSym).catch(() => null);
          const optAnalysis = analyzeIndexOptionContract(chain, {
            underlying: idxSym,
            direction: res.direction,
          });
          if (!optAnalysis.accepted || !optAnalysis.optionContractAnalysis) {
            rejectedLowProb += 1;
            keepRefused(idxSym, idxMode, 'OPTION_CONTRACT', 'No suitable option contract', res);
            continue;
          }
          const opt = optAnalysis.optionContractAnalysis;
          res.legs = [
            {
              symbol: opt.contractSymbol,
              optionType: opt.optionType,
              strike: opt.strike,
              expiry: opt.expiry,
              side: SetupDirection.BUY,
              indicativePremium: opt.ltp,
              lotSize: opt.lotSize,
            },
          ];
          res.rationale = [
            optAnalysis.underlyingAnalysis.note,
            `Option Contract (${opt.source}): ${opt.contractSymbol} · Exp ${opt.expiry} (${opt.daysToExpiry} DTE) · LTP ₹${opt.ltp} · Lot ${opt.lotSize} · Vol ${opt.volume} · OI ${opt.oi} · Theta Risk: ${opt.thetaDecayRisk}`,
            `Option Risk Plan: SL ₹${opt.optionStopLoss} · Targets ₹${opt.optionTargets.join(' / ₹')}${opt.iv !== null ? ` · IV ${opt.iv}%` : ''}${opt.greeks ? ` · Delta ${opt.greeks.delta}` : ''}`,
            ...res.rationale.filter((r) => !r.startsWith('Estimated Option Reference:')),
          ];
          indexCandidates.push(res);
        }
      }
    }

    const combined = [
      ...topStocks.map((c) => ({ ...c, category: SetupCategory.STOCKS, timeframe: '1d', instrumentType: InstrumentType.EQUITY })),
      ...topSwings.map((c) => ({ ...c, category: SetupCategory.SWING, timeframe: 'Swing 3-15d', instrumentType: InstrumentType.EQUITY })),
      ...indexCandidates.map((c) => ({ ...c, category: SetupCategory.INDEX_OPTIONS, timeframe: 'Index 1d', instrumentType: InstrumentType.OPTIDX })),
      ...topPositional.map((c) => ({ ...c, category: SetupCategory.POSITIONAL, timeframe: 'Positional 2-6w', instrumentType: InstrumentType.EQUITY })),
    ];

    const publishedKeys: string[] = [];
    if (combined.length > 0) {
      const now = new Date();
      const validUntil = new Date(now.getTime() + 24 * 60 * 60_000);
      const ruleVersion = 'v2.0.0';
      for (const c of combined) {
        const barCloseTimeIso = (c as { barCloseTimeIso?: string }).barCloseTimeIso ?? now.toISOString().slice(0, 10);
        const signalKey = buildDeterministicSignalKey({
          symbol: c.symbol,
          category: c.category,
          direction: c.direction,
          strategyType: c.strategyType,
          timeframe: c.timeframe,
          barCloseTimeIso,
          ruleVersion,
        });
        publishedKeys.push(signalKey);
        const known = await this.setupModel.findOne({ signalKey });
        // A setup that already failed or reached its target stays that way, even if the same bar is scanned again.
        if (known?.closedAt && known.statusReason !== NOT_CONFIRMED) continue;
        const payload = {
          symbol: c.symbol,
          instrumentType: c.instrumentType,
          category: c.category,
          direction: c.direction,
          strategyType: c.strategyType,
          timeframe: c.timeframe,
          entryZone: c.entryZone,
          stopLoss: c.stopLoss,
          targets: c.targets,
          riskReward: c.riskReward,
          score: c.score,
          scoreComponents: c.scoreComponents,
          rationale: c.rationale,
          invalidationCondition: c.invalidationCondition,
          legs: c.legs,
          status: known?.status === SetupStatus.TRIGGERED ? SetupStatus.TRIGGERED : SetupStatus.ACTIVE,
          freshness: DataFreshness.DELAYED,
          source: SCANNER_SOURCE,
          validUntil,
          ruleVersion,
          publishedAt: now,
          signalKey,
          barCloseTime: new Date(barCloseTimeIso),
        };
        try {
          const res = await this.setupModel.updateOne(
            { signalKey },
            { $set: payload, $unset: { statusReason: 1, closedAt: 1 } },
            { upsert: true },
          );
          const action = res.upsertedCount > 0 ? 'ACCEPTED' : 'UPDATED';
          this.recordAudit({
            signalKey,
            symbol: c.symbol,
            category: c.category,
            action,
            reason: `${action}: score=${c.score}, dir=${c.direction}, bar=${barCloseTimeIso}`,
          });
          if (res.upsertedId) {
            await this.setupEventModel.create({
              setupId: res.upsertedId,
              fromStatus: SetupStatus.ACTIVE,
              toStatus: SetupStatus.ACTIVE,
              reason: `ACCEPTED signalKey=${signalKey}`,
              actor: 'SYSTEM_SCANNER',
            }).catch(() => {});
          }
        } catch (err) {
          // Concurrent upsert race on unique signalKey is safe & idempotent
          this.recordAudit({
            signalKey,
            symbol: c.symbol,
            category: c.category,
            action: 'UPDATED',
            reason: `IDEMPOTENT_CONFLICT_HANDLED: ${(err as Error).message}`,
          });
        }
      }
    }

    // After a completed scan, setups it no longer confirms are closed, even when it found nothing.
    // Activated ones stay: the monitor follows them to their stop or target.
    if (scanned > 0) {
      await this.setupModel.updateMany(
        { source: SCANNER_SOURCE, status: SetupStatus.ACTIVE, signalKey: { $nin: publishedKeys } },
        { $set: { status: SetupStatus.EXPIRED, statusReason: NOT_CONFIRMED, closedAt: new Date() } },
      );
    }

    const buyCount = combined.filter((c) => c.direction === SetupDirection.BUY).length;
    const sellCount = combined.filter((c) => c.direction === SetupDirection.SELL).length;
    await this.scanRunModel
      ?.create({ at: to, scanned, found: combined.length, rejected: rejectedLowProb })
      .catch((err: Error) => this.logger.warn(`scan not logged: ${err.message}`));
    return { scanned, candidatesFound, rejectedLowProb, found: combined.length, buyCount, sellCount, swingCount: topSwings.length };
  }

  async getPerformanceReport(): Promise<SetupPerformanceReportDto> {
    const docs = await this.setupModel
      .find({
        status: {
          $in: [...OPEN_STATUSES, SetupStatus.EXPIRED, SetupStatus.STOP_REACHED, SetupStatus.INVALIDATED, SetupStatus.TARGET_1_REACHED],
        },
      })
      .sort({ publishedAt: -1 })
      .limit(80);

    const to = new Date();
    const fromDaily = new Date(to.getTime() - 30 * 24 * 60 * 60_000);
    const uniqueSymbols = [...new Set(docs.map((d) => d.symbol.split(' ')[0].toUpperCase()))].slice(0, 25);
    const dailyBarsMap = new Map<string, Array<{ time: Date; open: number; high: number; low: number; close: number; volume: number }>>();

    if (this.marketData) {
      for (let i = 0; i < uniqueSymbols.length; i += 15) {
        const batch = uniqueSymbols.slice(i, i + 15);
        const res = await Promise.all(batch.map((sym) => this.marketData!.getCandles(sym, '1d', fromDaily, to).catch(() => null)));
        batch.forEach((sym, idx) => {
          const bars = res[idx];
          if (bars && bars.length > 0) dailyBarsMap.set(sym, bars);
        });
      }
    }

    const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
    const outcomes: SetupOutcomeItem[] = docs.map((doc) => {
      const baseSym = doc.symbol.split(' ')[0].toUpperCase();
      const entryPrice = r2((doc.entryZone.min + doc.entryZone.max) / 2);
      const t1 = doc.targets[0] ?? entryPrice;
      const bars = dailyBarsMap.get(baseSym) ?? [];
      const pubTime = doc.publishedAt ? doc.publishedAt.getTime() : to.getTime();
      // Only evaluate bars strictly after publication to prevent intra-day look-ahead bias
      const afterBars = bars.filter((b) => b.time.getTime() > pubTime);
      const currentPrice = bars.length > 0 ? r2(bars[bars.length - 1].close) : entryPrice;

      let outcome: SetupOutcomeStatus = 'IN_PROGRESS';
      let highestTargetHit = 0;

      for (const b of afterBars) {
        if (doc.direction === SetupDirection.BUY) {
          if (b.low <= doc.stopLoss) {
            outcome = 'STOP_HIT';
            break;
          }
          if (b.high >= t1) {
            outcome = 'TARGET_HIT';
            highestTargetHit = doc.targets.filter((t) => b.high >= t).length;
            break;
          }
        } else {
          if (b.high >= doc.stopLoss) {
            outcome = 'STOP_HIT';
            break;
          }
          if (b.low <= t1) {
            outcome = 'TARGET_HIT';
            highestTargetHit = doc.targets.filter((t) => b.low <= t).length;
            break;
          }
        }
      }

      const exitRef =
        outcome === 'TARGET_HIT'
          ? t1
          : outcome === 'STOP_HIT'
            ? doc.stopLoss
            : currentPrice;
      const rawRet = doc.direction === SetupDirection.BUY
        ? ((exitRef - entryPrice) / Math.max(0.01, entryPrice)) * 100
        : ((entryPrice - exitRef) / Math.max(0.01, entryPrice)) * 100;

      return {
        setupId: doc._id.toString(),
        symbol: doc.symbol,
        category: doc.category,
        direction: doc.direction,
        timeframe: doc.timeframe,
        strategyType: doc.strategyType,
        score: doc.score,
        entryPrice,
        stopLoss: doc.stopLoss,
        target1: t1,
        currentPrice,
        outcome,
        highestTargetHit,
        returnPercent: r2(rawRet),
        evaluatedBars: afterBars.length,
        publishedAt: (doc.publishedAt ?? to).toISOString(),
      };
    });

    const buildBucket = (label: string, list: SetupOutcomeItem[]): AccuracyBucket => {
      const closedList = list.filter((x) => x.outcome === 'TARGET_HIT' || x.outcome === 'STOP_HIT');
      const wins = closedList.filter((x) => x.outcome === 'TARGET_HIT').length;
      const losses = closedList.filter((x) => x.outcome === 'STOP_HIT').length;
      const pending = list.filter((x) => x.outcome === 'IN_PROGRESS').length;
      const resolved = wins + losses;
      const winRatePercent = resolved > 0 ? r2((wins / resolved) * 100) : 0;
      // Average return computed strictly over resolved/closed outcomes (not mixed with open MTM)
      const avgReturnPercent = resolved > 0 ? r2(closedList.reduce((a, b) => a + b.returnPercent, 0) / resolved) : 0;
      return { label, totalSignals: list.length, resolvedSignals: resolved, wins, losses, pending, winRatePercent, avgReturnPercent };
    };

    const intradayItems = outcomes.filter(
      (o) =>
        o.category === SetupCategory.STOCKS ||
        o.category === SetupCategory.INDEX_OPTIONS ||
        o.category === SetupCategory.STOCK_OPTIONS ||
        /^(1m|5m|15m|1h|1d)$/i.test(o.timeframe),
    );
    const swingItems = outcomes.filter(
      (o) => o.category === SetupCategory.SWING || o.category === SetupCategory.POSITIONAL,
    );

    const byCategory: AccuracyBucket[] = [
      SetupCategory.STOCKS,
      SetupCategory.INDEX_OPTIONS,
      SetupCategory.STOCK_OPTIONS,
      SetupCategory.SWING,
      SetupCategory.POSITIONAL,
    ]
      .map((cat) => buildBucket(cat.replace('_', ' '), outcomes.filter((o) => o.category === cat)))
      .filter((b) => b.totalSignals > 0);

    // Intraday 15m rolling backtest across top liquid F&O stocks using real OHLCV bars
    const intradayTrades: IntradayBacktestTrade[] = [];
    const testSymbols = [...new Set([...uniqueSymbols, ...FNO_UNIVERSE.map((s) => s.symbol)])].slice(0, 20);

    if (this.marketData && this.strategy) {
      const from15d = new Date(to.getTime() - 15 * 24 * 60 * 60_000);
      const bars15mList = await Promise.all(
        testSymbols.map((sym) => this.marketData!.getCandles(sym, '15m', from15d, to).catch(() => null)),
      );
      testSymbols.forEach((sym, sIdx) => {
        const bars = bars15mList[sIdx];
        if (!bars || bars.length < 60) return;
        const mapped = bars.map((b) => ({
          openTime: b.time.toISOString(),
          open: b.open,
          high: b.high,
          low: b.low,
          close: b.close,
          volume: b.volume,
          isClosed: this.isBarClosed(b.time, '15m', to.getTime()),
        }));
        for (let i = 52; i < mapped.length - 5; i += 3) {
          const sig = this.strategy!.evaluateDirectionalSetup(mapped.slice(0, i + 1), sym);
          if (!sig) continue;
          // Next-bar realistic fill check: entryZone must be touched on bar i + 1
          const fillBar = mapped[i + 1];
          if (fillBar.low > sig.entryZone.max || fillBar.high < sig.entryZone.min) continue;

          const entryPrice = r2(Math.min(sig.entryZone.max, Math.max(sig.entryZone.min, fillBar.open)));
          const sl = sig.stopLoss;
          const t1 = sig.targets[0] ?? entryPrice;
          let outcome: 'TARGET_HIT' | 'STOP_HIT' | 'OPEN' = 'OPEN';
          const endIdx = Math.min(mapped.length - 1, i + 30);
          let exitPrice = r2(mapped[endIdx].close);

          for (let j = i + 2; j <= endIdx; j += 1) {
            const b = mapped[j];
            if (sig.direction === SetupDirection.BUY) {
              // Conservative stop-first when both SL and T1 occur in the same bar
              if (b.low <= sl) {
                outcome = 'STOP_HIT';
                exitPrice = sl;
                break;
              }
              if (b.high >= t1) {
                outcome = 'TARGET_HIT';
                exitPrice = t1;
                break;
              }
            } else {
              if (b.high >= sl) {
                outcome = 'STOP_HIT';
                exitPrice = sl;
                break;
              }
              if (b.low <= t1) {
                outcome = 'TARGET_HIT';
                exitPrice = t1;
                break;
              }
            }
          }

          const grossRet =
            sig.direction === SetupDirection.BUY
              ? ((exitPrice - entryPrice) / Math.max(0.01, entryPrice)) * 100
              : ((entryPrice - exitPrice) / Math.max(0.01, entryPrice)) * 100;
          // Deduct conservative 0.08% round-trip costs only on closed trades; 0.04% entry-only on OPEN
          const costPct = outcome === 'OPEN' ? 0.04 : 0.08;
          const netRet = r2(grossRet - costPct);

          intradayTrades.push({
            symbol: sym,
            direction: sig.direction,
            entryTime: fillBar.openTime,
            entryPrice,
            exitPrice: r2(exitPrice),
            stopLoss: sl,
            target1: t1,
            outcome,
            returnPercent: netRet,
          });
        }
      });
    }

    const resolvedIntraday = intradayTrades.filter((t) => t.outcome === 'TARGET_HIT' || t.outcome === 'STOP_HIT');
    const btWins = resolvedIntraday.filter((t) => t.outcome === 'TARGET_HIT').length;
    const btLosses = resolvedIntraday.filter((t) => t.outcome === 'STOP_HIT').length;
    const btOpen = intradayTrades.filter((t) => t.outcome === 'OPEN').length;
    const btResolved = btWins + btLosses;
    const btWinRate = btResolved > 0 ? r2((btWins / btResolved) * 100) : 0;
    const btAvgRet = btResolved > 0
      ? r2(resolvedIntraday.reduce((a, b) => a + b.returnPercent, 0) / btResolved)
      : 0;

    return {
      evaluatedAt: to.toISOString(),
      overall: buildBucket('All Setups', outcomes),
      intraday: buildBucket('Intraday', intradayItems),
      swing: buildBucket('Swing & Positional', swingItems),
      byCategory,
      outcomes: outcomes.slice(0, 40),
      intradayBacktest: {
        symbolsTested: testSymbols.length,
        timeframe: '15m',
        lookbackDays: 15,
        totalSignals: intradayTrades.length,
        wins: btWins,
        losses: btLosses,
        open: btOpen,
        winRatePercent: btWinRate,
        avgReturnPercent: btAvgRet,
        recentTrades: intradayTrades.sort((a, b) => b.entryTime.localeCompare(a.entryTime)).slice(0, 25),
      },
    };
  }

  /**
   * AI - ZTH (Zero-to-Hero) scanner for NIFTY & BANKNIFTY:
   * Evaluates 09:20-14:40 IST window, VWAP, PCR, and Writer Squeeze / Expiry Wall Trap setups.
   */
  async scanZth() {
    const now = new Date();
    const ist = new Date(now.getTime() + 5.5 * 3600 * 1000);
    const day = ist.getUTCDay();
    const mins = ist.getUTCHours() * 60 + ist.getUTCMinutes();
    const windowOpen = day !== 0 && day !== 6 && mins >= 9 * 60 + 20 && mins <= 14 * 60 + 40;
    const windowLabel =
      day === 0 || day === 6
        ? 'Weekend · ZTH window 09:20-14:40 IST'
        : windowOpen
          ? 'ZTH Active Window (09:20-14:40 IST)'
          : 'OUTSIDE_ZTH_HOURS (09:20-14:40 IST)';

    const from = new Date(now.getTime() - 3 * DAY_MS);
    const scans: Array<{ symbol: string; status: 'READY' | 'REJECTED'; reason: string; barTime: string }> = [];
    const indices: Array<{
      underlying: string;
      spot: number;
      vwap: number | null;
      pcr: number | null;
      maxPain: number | null;
      barTime: string;
      status: string;
      reason: string;
      /** The chain is NSE's live one, not a model. */
      live: boolean;
      candidate: {
        strike: number;
        optionType: OptionType;
        expiry: string;
        ltp: number;
        lotSize: number;
        sl: number;
        t1: number;
        t2: number;
        strategy: string;
      } | null;
      /** Signals from the other setup modules, each with its own contract. */
      others: Array<{ module: 'TRAP' | 'GAMMA'; candidate: { strike: number; optionType: OptionType; expiry: string; ltp: number; lotSize: number; sl: number; t1: number; t2: number; strategy: string } }>;
    }> = [];

    for (const underlying of ['NIFTY', 'BANKNIFTY']) {
      const [candles, chain] = await Promise.all([
        this.marketData ? this.marketData.getCandles(underlying, '5m', from, now).then((r) => r ?? []).catch(() => []) : Promise.resolve([]),
        this.optionsService ? this.optionsService.getLiveOrSimulatedChain(underlying).catch(() => null) : Promise.resolve(null),
      ]);

      const latest = candles[candles.length - 1];
      const barTime = latest?.time ? latest.time.toISOString() : now.toISOString();
      const spot = chain?.spotPrice ?? latest?.close ?? 0;

      // Compute session VWAP from latest 40 5m bars
      const sessionBars = candles.slice(-40);
      let pv = 0;
      let vol = 0;
      for (const b of sessionBars) {
        const v = Math.max(1, b.volume ?? 0);
        pv += ((b.high + b.low + b.close) / 3) * v;
        vol += v;
      }
      const vwap = vol > 0 ? round2(pv / vol) : null;
      const pcr = chain?.pcr ?? null;
      const maxPain = chain?.maxPain ?? null;

      let candidate: (typeof indices)[number]['candidate'] = null;
      let reason = windowOpen ? 'NO_SQUEEZE_WALL' : 'OUTSIDE_ZTH_HOURS (09:20-14:40 IST)';
      let status = windowOpen ? 'SCANNING' : 'OUTSIDE WINDOW';

      // The contract one strike out of the money on this side, priced from the chain.
      const contractFor = (optType: OptionType, strategy: string) => {
        const step = underlying === 'BANKNIFTY' ? 100 : 50;
        const targetStrike = Math.round(spot / step) * step + (optType === OptionType.CE ? step : -step);
        const row = [...(chain?.strikes ?? [])].sort((a, b) => Math.abs(a.strike - targetStrike) - Math.abs(b.strike - targetStrike))[0];
        const leg = optType === OptionType.CE ? row?.ce : row?.pe;
        if (!chain || !row || !leg || leg.ltp <= 0) return null;
        return {
          strike: row.strike,
          optionType: optType,
          expiry: chain.expiry,
          ltp: leg.ltp,
          lotSize: chain.lotSize ?? (underlying === 'NIFTY' ? 65 : 30),
          sl: Math.max(0.5, round2(leg.ltp * 0.65)),
          t1: round2(leg.ltp * 1.6),
          t2: round2(leg.ltp * 2.4),
          strategy,
        };
      };

      if (chain && chain.strikes.length > 0) {
        const bullishSqueeze = (vwap === null || spot >= vwap) && (pcr === null || pcr >= 1.05);
        const bearishSqueeze = (vwap === null || spot <= vwap) && (pcr === null || pcr <= 0.88);
        const optType = bullishSqueeze ? OptionType.CE : bearishSqueeze ? OptionType.PE : pcr !== null && pcr >= 1 ? OptionType.CE : OptionType.PE;
        candidate = contractFor(optType, 'Writer Squeeze Breakout');
        if (candidate && windowOpen && (bullishSqueeze || bearishSqueeze)) {
          status = 'SQUEEZE_CONFIRMED';
          reason = `${candidate.strategy} (${optType} ${candidate.strike})`;
        }
      }

      // These read finished bars only, and only while the bar is recent.
      const fresh = windowOpen && latest?.time !== undefined && now.getTime() - latest.time.getTime() <= 15 * 60_000;
      const signals = fresh
        ? ([
            ['TRAP', 'Wall reversal', wallReversal(candles, { now, vwap, maxPain })],
            ['GAMMA', 'Afternoon breakout', afternoonBreakout(candles, now)],
          ] as const)
        : [];
      const others = signals.flatMap(([module, name, side]) => {
        const found = side ? contractFor(side === 'CE' ? OptionType.CE : OptionType.PE, name) : null;
        return found ? [{ module, candidate: found }] : [];
      });

      scans.push({
        symbol: underlying,
        status: windowOpen && status === 'SQUEEZE_CONFIRMED' ? 'READY' : 'REJECTED',
        reason,
        barTime,
      });

      indices.push({
        underlying,
        spot: round2(spot),
        vwap,
        pcr,
        maxPain,
        barTime,
        status,
        reason,
        live: isLiveChain(chain?.source),
        candidate,
        others,
      });
    }

    if (windowOpen) await this.keepZthScans(indices).catch((err: Error) => this.logger.warn(`scan history not saved: ${err.message}`));

    return {
      evaluatedAt: now.toISOString(),
      windowOpen,
      windowLabel,
      indices,
      scans,
    };
  }

  /** One row a bar and index. A signal seen on a bar stays, whatever later checks of the same bar find. */
  private async keepZthScans(indices: Array<{ underlying: string; barTime: string; status: string; reason: string; spot: number; pcr: number | null; others: Array<{ candidate: { strategy: string; optionType: string; strike: number } }> }>): Promise<void> {
    if (!this.zthScanModel) return;
    for (const index of indices) {
      if (index.spot <= 0) continue;
      const found = [
        ...(index.status === 'SQUEEZE_CONFIRMED' ? [index.reason] : []),
        ...index.others.map(({ candidate }) => `${candidate.strategy} (${candidate.optionType} ${candidate.strike})`),
      ];
      const signal = found.length > 0;
      const row = { signal, reason: signal ? found.join(', ') : index.reason, spot: index.spot, pcr: index.pcr };
      await this.zthScanModel.updateOne(
        { underlying: index.underlying, barTime: new Date(index.barTime) },
        signal ? { $set: row } : { $setOnInsert: row },
        { upsert: true },
      );
    }
  }

  /** Newest first; about three sessions of both indices. */
  async zthHistory(): Promise<ZthScanRowDto[]> {
    const rows = (await this.zthScanModel?.find().sort({ barTime: -1, underlying: 1 }).limit(400)) ?? [];
    return rows.map((r) => ({ underlying: r.underlying, barTime: r.barTime.toISOString(), signal: r.signal, reason: r.reason, spot: r.spot, pcr: r.pcr ?? null }));
  }

  /** NIFTY and BANKNIFTY option buys: opening-range breakout and range-move signals from closed 5-minute bars. */
  async scanComeBack(): Promise<ComeBackScanDto> {
    const now = new Date();
    const from = new Date(now.getTime() - 10 * DAY_MS);

    const indices = await Promise.all(
      COMEBACK_INDICES.map(async ({ underlying, step, minRange, lotSize }) => {
        const [bars, chain] = await Promise.all([
          this.marketData ? this.marketData.getCandles(underlying, '5m', from, now).then((r) => r ?? []).catch(() => []) : Promise.resolve([]),
          this.optionsService ? this.optionsService.getLiveOrSimulatedChain(underlying).catch(() => null) : Promise.resolve(null),
        ]);
        const result = evaluateComeBack(bars, { now, minRange });
        const spot = round2(chain?.spotPrice ?? bars[bars.length - 1]?.close ?? 0);
        const atm = Math.round(spot / step) * step;
        const tick = (price: number) => Math.round(price * 20) / 20;
        const legsFor = (optionType: OptionType) => {
          const inward = optionType === OptionType.CE ? -step : step;
          return ([['ITM1', atm + inward], ['ATM', atm], ['OTM1', atm - inward]] as const).flatMap(([label, strike]) => {
            const row = chain?.strikes.find((r) => r.strike === strike);
            const ltp = (optionType === OptionType.CE ? row?.ce : row?.pe)?.ltp ?? 0;
            return ltp > 0 ? [{ label, strike, optionType, ltp, stopLoss: tick(ltp * 0.85), target: tick(ltp * 1.3) }] : [];
          });
        };
        return {
          underlying,
          spot,
          pcr: chain?.pcr ?? null,
          expiry: chain?.expiry ?? '',
          lotSize: chain?.lotSize ?? lotSize,
          minRange,
          live: isLiveChain(chain?.source),
          ...result,
          legs: { CE: legsFor(OptionType.CE), PE: legsFor(OptionType.PE) },
        };
      }),
    );

    return { evaluatedAt: now.toISOString(), indices };
  }
}
