import { BadRequestException, ForbiddenException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { PortfolioDto, PortfolioHealthDto, PortfolioRefreshResult, StressScenarioDto, StressScenarioResultDto } from '@atp/types';
import { Portfolio, PortfolioDocument } from '../database/schemas/portfolio.schema';
import { LiveMarketDataAdapter } from '../market-overview/market-data.adapter';

const STALE_AFTER_MS = 24 * 60 * 60 * 1000;

export const STRESS_SCENARIOS: StressScenarioDto[] = [
  { code: 'MARKET_DOWN_5', name: 'Index -5%', description: 'Broad market falls 5% in a session.', marketShockPercent: -5 },
  { code: 'MARKET_DOWN_10', name: 'Index -10%', description: 'Broad market correction of 10%.', marketShockPercent: -10 },
  { code: 'MARKET_UP_5', name: 'Index +5%', description: 'Broad market rallies 5%.', marketShockPercent: 5 },
  {
    code: 'BANKING_SHOCK',
    name: 'Banking sector shock',
    description: 'Banking/financial holdings fall 12%, others fall 2%.',
    marketShockPercent: -2,
    sectorShocks: { BANKING: -12, FINANCIALS: -12, FINANCIAL: -12 },
  },
  {
    code: 'IT_SHOCK',
    name: 'IT sector shock',
    description: 'IT holdings fall 10%, others unchanged.',
    marketShockPercent: 0,
    sectorShocks: { IT: -10, TECHNOLOGY: -10 },
  },
];

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

@Injectable()
export class PortfolioService {
  constructor(
    @InjectModel(Portfolio.name) private readonly portfolioModel: Model<PortfolioDocument>,
    @Optional() private readonly marketData?: LiveMarketDataAdapter,
  ) {}

  private toDto(doc: PortfolioDocument): PortfolioDto {
    const holdings = (doc.holdings ?? []).map((h) => {
      const marketValue = round2(h.quantity * h.currentPrice);
      const unrealizedPnl = round2((h.currentPrice - h.averageCost) * h.quantity);
      return {
        id: (h as unknown as { _id: Types.ObjectId })._id.toString(),
        symbol: h.symbol,
        sector: h.sector,
        quantity: h.quantity,
        averageCost: h.averageCost,
        currentPrice: h.currentPrice,
        marketValue,
        unrealizedPnl,
      };
    });

    const totalValue = round2(holdings.reduce((acc, h) => acc + h.marketValue, 0));
    const totalUnrealizedPnl = round2(holdings.reduce((acc, h) => acc + h.unrealizedPnl, 0));
    const totalInvested = round2((doc.holdings ?? []).reduce((acc, h) => acc + h.quantity * h.averageCost, 0));
    const dayReturn = round2(
      (doc.holdings ?? []).reduce((acc, h) => acc + (h.previousClose ? (h.currentPrice - h.previousClose) * h.quantity : 0), 0),
    );
    const prevValue = totalValue - dayReturn;
    const stamps = (doc.holdings ?? []).map((h) => h.priceUpdatedAt?.getTime()).filter((t): t is number => !!t);
    const oldest = stamps.length === (doc.holdings ?? []).length && stamps.length > 0 ? Math.min(...stamps) : undefined;

    return {
      id: doc._id.toString(),
      name: doc.name,
      source: doc.source,
      holdings,
      totalValue,
      totalUnrealizedPnl,
      totalInvested,
      totalPnlPercent: totalInvested > 0 ? round2((totalUnrealizedPnl / totalInvested) * 100) : 0,
      dayReturn,
      dayReturnPercent: prevValue > 0 ? round2((dayReturn / prevValue) * 100) : 0,
      pricesAsOf: oldest ? new Date(oldest).toISOString() : undefined,
      pricesStale: holdings.length > 0 && (oldest === undefined || Date.now() - oldest > STALE_AFTER_MS),
    };
  }

  /** Re-prices every holding from the market-data adapter. Holdings with no quote keep their last price and are reported as failed. */
  async refreshPrices(userId: string, id: string): Promise<PortfolioRefreshResult> {
    const doc = await this.getOwned(userId, id);
    const quotes = (await this.marketData?.getQuotes(doc.holdings.map((h) => h.symbol))) ?? {};
    const updated: string[] = [];
    const failed: string[] = [];
    const now = new Date();
    for (const h of doc.holdings) {
      const q = quotes[h.symbol];
      if (q) {
        h.currentPrice = q.price;
        h.previousClose = q.previousClose;
        h.priceUpdatedAt = now;
        updated.push(h.symbol);
      } else {
        failed.push(h.symbol);
      }
    }
    if (updated.length > 0) await doc.save();
    return {
      portfolio: this.toDto(doc),
      updated,
      failed,
      source: this.marketData ? 'YAHOO_NSE_FEED' : 'NO_PROVIDER',
    };
  }

  static scoreHealth(topWeight: number, maxSectorWeight: number, holdingCount: number): number {
    let score = 10;
    if (topWeight > 20) score -= Math.min(3.5, (topWeight - 20) * 0.1);
    if (maxSectorWeight > 35) score -= Math.min(3.5, (maxSectorWeight - 35) * 0.1);
    if (holdingCount < 5) score -= (5 - holdingCount) * 0.5;
    return Math.round(Math.max(1, score) * 10) / 10;
  }

  private async getOwned(userId: string, id: string): Promise<PortfolioDocument> {
    if (!Types.ObjectId.isValid(id)) {
      throw new NotFoundException({ code: 'PORTFOLIO_NOT_FOUND', message: 'Portfolio not found' });
    }
    const doc = await this.portfolioModel.findById(id);
    if (!doc) {
      throw new NotFoundException({ code: 'PORTFOLIO_NOT_FOUND', message: 'Portfolio not found' });
    }
    if (doc.userId.toString() !== userId) {
      throw new ForbiddenException({ code: 'FORBIDDEN_PORTFOLIO', message: 'Access denied' });
    }
    return doc;
  }

  async list(userId: string): Promise<PortfolioDto[]> {
    const docs = await this.portfolioModel.find({ userId: new Types.ObjectId(userId) }).sort({ createdAt: 1 });
    return docs.map((d) => this.toDto(d));
  }

  async create(userId: string, name: string): Promise<PortfolioDto> {
    const doc = await this.portfolioModel.create({
      userId: new Types.ObjectId(userId),
      name: name.trim(),
      source: 'MANUAL_ENTRY',
      holdings: [],
    });
    return this.toDto(doc);
  }

  async getHoldings(userId: string, id: string): Promise<PortfolioDto> {
    return this.toDto(await this.getOwned(userId, id));
  }

  async addHolding(
    userId: string,
    id: string,
    payload: { symbol: string; sector: string; quantity: number; averageCost: number; currentPrice: number },
  ): Promise<PortfolioDto> {
    const doc = await this.getOwned(userId, id);
    doc.holdings.push({
      symbol: payload.symbol.toUpperCase().trim(),
      sector: payload.sector.trim(),
      quantity: payload.quantity,
      averageCost: payload.averageCost,
      currentPrice: payload.currentPrice,
    });
    await doc.save();
    return this.toDto(doc);
  }

  async getHealth(userId: string, id: string): Promise<PortfolioHealthDto> {
    const dto = this.toDto(await this.getOwned(userId, id));
    if (dto.totalValue <= 0 || dto.holdings.length === 0) {
      return {
        portfolioId: dto.id,
        diversificationScore: 0,
        topHoldingWeightPercent: 0,
        sectorWeights: [],
        warnings: ['No holdings recorded in portfolio'],
        score: 0,
        label: 'Empty',
      };
    }

    const weights = dto.holdings.map((h) => round2((h.marketValue / dto.totalValue) * 100));
    const topHoldingWeightPercent = Math.max(...weights);

    const sectorMap = new Map<string, number>();
    for (const h of dto.holdings) {
      sectorMap.set(h.sector, (sectorMap.get(h.sector) ?? 0) + h.marketValue);
    }

    const sectorWeights = Array.from(sectorMap.entries()).map(([sector, val]) => ({
      sector,
      weightPercent: round2((val / dto.totalValue) * 100),
    }));

    const warnings: string[] = [];
    if (topHoldingWeightPercent > 40) {
      warnings.push(`Single-stock concentration high (${topHoldingWeightPercent}%)`);
    }
    if (sectorWeights.some((s) => s.weightPercent > 50)) {
      warnings.push('Single-sector exposure exceeds 50%');
    }

    const diversificationScore = Math.max(10, Math.min(100, Math.round(100 - topHoldingWeightPercent * 0.7)));
    const score = PortfolioService.scoreHealth(
      topHoldingWeightPercent,
      Math.max(...sectorWeights.map((s) => s.weightPercent)),
      dto.holdings.length,
    );
    if (dto.pricesStale) warnings.push('Prices are outdated; refresh to update holdings');
    return {
      portfolioId: dto.id,
      diversificationScore,
      topHoldingWeightPercent,
      sectorWeights,
      warnings,
      score,
      label: score >= 7 ? 'Healthy' : score >= 4.5 ? 'Needs attention' : 'At risk',
    };
  }

  listStressScenarios(): StressScenarioDto[] {
    return STRESS_SCENARIOS;
  }

  async stressTest(
    userId: string,
    id: string,
    marketShockPercent?: number,
    scenarioCode?: string,
  ): Promise<StressScenarioResultDto> {
    const dto = this.toDto(await this.getOwned(userId, id));

    let scenarioName: string;
    let shockFor: (sector: string) => number;
    if (scenarioCode) {
      const sc = STRESS_SCENARIOS.find((x) => x.code === scenarioCode);
      if (!sc) {
        throw new NotFoundException({ code: 'SCENARIO_NOT_FOUND', message: 'Unknown stress scenario' });
      }
      scenarioName = sc.name;
      shockFor = (sector) => sc.sectorShocks?.[sector.toUpperCase().trim()] ?? sc.marketShockPercent;
    } else if (marketShockPercent !== undefined) {
      if (marketShockPercent <= -100 || marketShockPercent > 100) {
        throw new BadRequestException({ code: 'INVALID_SHOCK', message: 'Shock must be between -100% (exclusive) and +100%' });
      }
      scenarioName = `Market shock ${marketShockPercent >= 0 ? '+' : ''}${marketShockPercent}%`;
      shockFor = () => marketShockPercent;
    } else {
      throw new BadRequestException({ code: 'SCENARIO_REQUIRED', message: 'Provide scenarioCode or marketShockPercent' });
    }

    const projectedValue = round2(dto.holdings.reduce((acc, h) => acc + h.marketValue * (1 + shockFor(h.sector) / 100), 0));
    const impact = round2(projectedValue - dto.totalValue);
    return {
      portfolioId: dto.id,
      scenario: scenarioName,
      currentValue: dto.totalValue,
      projectedValue,
      projectedImpact: impact,
      projectedImpactPercent: dto.totalValue > 0 ? round2((impact / dto.totalValue) * 100) : 0,
      note: 'Beta=1.0 linear sensitivity assumption; informational scenario analysis, not a forecast.',
    };
  }
}
