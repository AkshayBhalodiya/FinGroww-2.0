import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { MARKET_DATA_PROVIDER, MarketDataProvider } from '../market-data/market-data.provider';
import { FNO_UNIVERSE } from '../market-overview/fno-universe';
import { BreakoutStrategyService } from '../strategy/breakout-strategy.service';
import {
  AccuracyBucket,
  ApplySetupRequest,
  ApplySetupResponse,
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
import { Setup, SetupDocument } from '../database/schemas/setup.schema';
import { SetupEvent, SetupEventDocument } from '../database/schemas/setup-event.schema';
import { AppliedSetup, AppliedSetupDocument } from '../database/schemas/applied-setup.schema';
import {
  UserSetupPreference,
  UserSetupPreferenceDocument,
} from '../database/schemas/user-setup-preference.schema';
import { TradesService } from '../trades/trades.service';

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
  ) {}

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
      rationale: doc.rationale,
      invalidationCondition: doc.invalidationCondition,
      legs: doc.legs,
      status: doc.status,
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
      status: filters.status ?? SetupStatus.ACTIVE,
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
    if (setup.status !== SetupStatus.ACTIVE || setup.validUntil <= new Date()) {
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

  async scanLiveSetups(): Promise<{ scanned: number; found: number; buyCount: number; sellCount: number; swingCount: number }> {
    if (!this.marketData || !this.strategy) {
      return { scanned: 0, found: 0, buyCount: 0, sellCount: 0, swingCount: 0 };
    }
    const to = new Date();
    const from = new Date(to.getTime() - 120 * 24 * 60 * 60_000);
    const stockCandidates: Array<NonNullable<ReturnType<BreakoutStrategyService['evaluateDirectionalSetup']>>> = [];
    const swingCandidates: Array<NonNullable<ReturnType<BreakoutStrategyService['evaluateSwingSetup']>>> = [];
    let scanned = 0;

    for (let i = 0; i < FNO_UNIVERSE.length; i += 20) {
      const batch = FNO_UNIVERSE.slice(i, i + 20);
      const barsList = await Promise.all(
        batch.map((s) => this.marketData!.getCandles(s.symbol, '1d', from, to).catch(() => null)),
      );
      batch.forEach((stock, idx) => {
        const bars = barsList[idx];
        if (!bars || bars.length < 52) return;
        scanned += 1;
        const mappedBars = bars.map((b) => ({
          openTime: b.time.toISOString(),
          open: b.open,
          high: b.high,
          low: b.low,
          close: b.close,
          volume: b.volume,
          isClosed: true,
        }));
        const evalResult = this.strategy!.evaluateDirectionalSetup(mappedBars, stock.symbol);
        if (evalResult) stockCandidates.push(evalResult);
        const swingResult = this.strategy!.evaluateSwingSetup(mappedBars, stock.symbol);
        if (swingResult) swingCandidates.push(swingResult);
      });
    }

    const topStocks = stockCandidates.sort((a, b) => b.score - a.score).slice(0, 30);
    const topSwings = swingCandidates.sort((a, b) => b.score - a.score).slice(0, 30);

    // Also scan NIFTY & BANKNIFTY for Index Options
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
          isClosed: true,
        }));
        const res = this.strategy.evaluateDirectionalSetup(mapped, idxSym) ?? this.strategy.evaluateSwingSetup(mapped, idxSym);
        if (res) indexCandidates.push(res);
      }
    }

    // Positional: top high-score (>=85) trend setups held for multi-week
    const topPositional = topStocks.filter((c) => c.score >= 85).slice(0, 15);

    const combined = [
      ...topStocks.map((c) => ({ ...c, category: SetupCategory.STOCKS, timeframe: '1d', instrumentType: InstrumentType.EQUITY })),
      ...topSwings.map((c) => ({ ...c, category: SetupCategory.SWING, timeframe: 'Swing 3-15d', instrumentType: InstrumentType.EQUITY })),
      ...indexCandidates.map((c) => ({ ...c, category: SetupCategory.INDEX_OPTIONS, timeframe: 'Index 1d', instrumentType: InstrumentType.OPTIDX })),
      ...topPositional.map((c) => ({ ...c, category: SetupCategory.POSITIONAL, timeframe: 'Positional 2-6w', instrumentType: InstrumentType.EQUITY })),
    ];

    if (combined.length > 0) {
      await this.setupModel.updateMany(
        { source: 'LIVE_STRATEGY_SCANNER', status: SetupStatus.ACTIVE },
        { $set: { status: SetupStatus.EXPIRED } },
      );
      const now = new Date();
      const validUntil = new Date(now.getTime() + 24 * 60 * 60_000);
      await this.setupModel.insertMany(
        combined.map((c) => ({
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
          status: SetupStatus.ACTIVE,
          freshness: DataFreshness.DELAYED,
          source: 'LIVE_STRATEGY_SCANNER',
          validUntil,
          ruleVersion: 'v2.0.0',
          publishedAt: now,
        })),
      );
    }

    const buyCount = combined.filter((c) => c.direction === SetupDirection.BUY).length;
    const sellCount = combined.filter((c) => c.direction === SetupDirection.SELL).length;
    return { scanned, found: combined.length, buyCount, sellCount, swingCount: topSwings.length };
  }

  async getPerformanceReport(): Promise<SetupPerformanceReportDto> {
    const docs = await this.setupModel
      .find({ status: { $in: [SetupStatus.ACTIVE, SetupStatus.EXPIRED] } })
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
      const afterBars = bars.filter((b) => b.time.getTime() >= pubTime - 24 * 60 * 60_000);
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
      const wins = list.filter((x) => x.outcome === 'TARGET_HIT').length;
      const losses = list.filter((x) => x.outcome === 'STOP_HIT').length;
      const pending = list.filter((x) => x.outcome === 'IN_PROGRESS').length;
      const resolved = wins + losses;
      const winRatePercent = resolved > 0 ? r2((wins / resolved) * 100) : 0;
      const avgReturnPercent = list.length > 0 ? r2(list.reduce((a, b) => a + b.returnPercent, 0) / list.length) : 0;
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
          isClosed: true,
        }));
        for (let i = 52; i < mapped.length - 4; i += 2) {
          const sig = this.strategy!.evaluateDirectionalSetup(mapped.slice(0, i + 1), sym);
          if (!sig) continue;
          const entryPrice = r2((sig.entryZone.min + sig.entryZone.max) / 2);
          const sl = sig.stopLoss;
          const t1 = sig.targets[0] ?? entryPrice;
          let outcome: 'TARGET_HIT' | 'STOP_HIT' | 'OPEN' = 'OPEN';
          const endIdx = Math.min(mapped.length - 1, i + 30);
          let exitPrice = r2(mapped[endIdx].close);

          for (let j = i + 1; j <= endIdx; j += 1) {
            const b = mapped[j];
            if (sig.direction === SetupDirection.BUY) {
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

          const ret =
            sig.direction === SetupDirection.BUY
              ? ((exitPrice - entryPrice) / Math.max(0.01, entryPrice)) * 100
              : ((entryPrice - exitPrice) / Math.max(0.01, entryPrice)) * 100;

          intradayTrades.push({
            symbol: sym,
            direction: sig.direction,
            entryTime: mapped[i].openTime,
            entryPrice,
            exitPrice: r2(exitPrice),
            stopLoss: sl,
            target1: t1,
            outcome,
            returnPercent: r2(ret),
          });
        }
      });
    }

    const btWins = intradayTrades.filter((t) => t.outcome === 'TARGET_HIT').length;
    const btLosses = intradayTrades.filter((t) => t.outcome === 'STOP_HIT').length;
    const btOpen = intradayTrades.filter((t) => t.outcome === 'OPEN').length;
    const btResolved = btWins + btLosses;
    const btWinRate = btResolved > 0 ? r2((btWins / btResolved) * 100) : 0;
    const btAvgRet = intradayTrades.length > 0
      ? r2(intradayTrades.reduce((a, b) => a + b.returnPercent, 0) / intradayTrades.length)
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
}
