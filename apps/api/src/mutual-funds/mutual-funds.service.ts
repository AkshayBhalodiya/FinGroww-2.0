import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { MfHoldingDto, MfPortfolioDto, MutualFundDto } from '@atp/types';
import { MfHolding, MfHoldingDocument } from '../database/schemas/mf-holding.schema';
import { FUNDS } from './fund-catalog';

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

@Injectable()
export class MutualFundsService {
  constructor(@InjectModel(MfHolding.name) private readonly model: Model<MfHoldingDocument>) {}

  catalog(): MutualFundDto[] {
    return FUNDS;
  }

  static buildPortfolio(rows: Array<{ id: string; schemeCode: string; units: number; avgNav: number }>): MfPortfolioDto {
    const holdings: MfHoldingDto[] = [];
    for (const row of rows) {
      const fund = FUNDS.find((f) => f.schemeCode === row.schemeCode);
      if (!fund) continue;
      const invested = r2(row.units * row.avgNav);
      const currentValue = r2(row.units * fund.nav);
      const prevNav = fund.nav / (1 + fund.navChangePercent / 100);
      holdings.push({
        id: row.id,
        fund,
        units: row.units,
        avgNav: row.avgNav,
        invested,
        currentValue,
        gain: r2(currentValue - invested),
        gainPercent: invested > 0 ? r2(((currentValue - invested) / invested) * 100) : 0,
        dayChange: r2(row.units * (fund.nav - prevNav)),
      });
    }
    const currentValue = r2(holdings.reduce((a, h) => a + h.currentValue, 0));
    const invested = r2(holdings.reduce((a, h) => a + h.invested, 0));
    const dayReturn = r2(holdings.reduce((a, h) => a + h.dayChange, 0));
    const prev = currentValue - dayReturn;
    return {
      holdings,
      currentValue,
      invested,
      dayReturn,
      dayReturnPercent: prev > 0 ? r2((dayReturn / prev) * 100) : 0,
      score: currentValue > 0 ? Math.round((holdings.reduce((a, h) => a + h.fund.score * h.currentValue, 0) / currentValue) * 10) / 10 : 0,
      redFlags: holdings.flatMap((h) => h.fund.redFlags.map((flag) => ({ schemeCode: h.fund.schemeCode, fundName: h.fund.name, flag }))),
      navAsOf: new Date().toISOString(),
      source: 'CURATED_MVP_FEED',
    };
  }

  async portfolio(userId: string): Promise<MfPortfolioDto> {
    const docs = await this.model.find({ userId: new Types.ObjectId(userId) }).sort({ createdAt: 1 });
    return MutualFundsService.buildPortfolio(
      docs.map((d) => ({ id: d._id.toString(), schemeCode: d.schemeCode, units: d.units, avgNav: d.avgNav })),
    );
  }

  async addHolding(userId: string, payload: { schemeCode: string; units: number; avgNav: number }): Promise<MfPortfolioDto> {
    const code = payload.schemeCode.toUpperCase().trim();
    if (!FUNDS.some((f) => f.schemeCode === code)) {
      throw new NotFoundException({ code: 'FUND_NOT_FOUND', message: 'Unknown scheme code' });
    }
    try {
      await this.model.create({ userId: new Types.ObjectId(userId), schemeCode: code, units: payload.units, avgNav: payload.avgNav });
    } catch (e) {
      if ((e as { code?: number }).code === 11000) {
        throw new ConflictException({ code: 'FUND_ALREADY_HELD', message: 'Fund already in your holdings' });
      }
      throw e;
    }
    return this.portfolio(userId);
  }

  async removeHolding(userId: string, id: string): Promise<MfPortfolioDto> {
    if (!Types.ObjectId.isValid(id)) throw new NotFoundException({ code: 'HOLDING_NOT_FOUND', message: 'Holding not found' });
    const doc = await this.model.findById(id);
    if (!doc) throw new NotFoundException({ code: 'HOLDING_NOT_FOUND', message: 'Holding not found' });
    if (doc.userId.toString() !== userId) throw new ForbiddenException({ code: 'FORBIDDEN_HOLDING', message: 'Access denied' });
    await doc.deleteOne();
    return this.portfolio(userId);
  }
}
