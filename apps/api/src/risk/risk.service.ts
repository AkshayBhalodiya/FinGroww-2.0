import { BadRequestException, Injectable, Optional } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  InstrumentType,
  PositionSizeRequest,
  PositionSizeResponse,
  RiskRewardRequest,
  RiskRewardResponse,
  RiskSettings,
  SetupDirection,
  TradeStatus,
} from '@atp/types';
import { RiskProfile, RiskProfileDocument } from '../database/schemas/risk-profile.schema';
import { Trade, TradeDocument } from '../database/schemas/trade.schema';

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

@Injectable()
export class RiskService {
  constructor(
    @InjectModel(RiskProfile.name) private readonly riskModel: Model<RiskProfileDocument>,
    @Optional() @InjectModel(Trade.name) private readonly tradeModel?: Model<TradeDocument>,
  ) {}

  async getSettings(userId: string): Promise<RiskSettings> {
    const uid = new Types.ObjectId(userId);
    let doc = await this.riskModel.findOne({ userId: uid });
    if (!doc) {
      doc = await this.riskModel.create({ userId: uid });
    }
    return {
      capital: doc.capital,
      riskPerTradePercent: doc.riskPerTradePercent,
      dailyLossLimit: doc.dailyLossLimit,
      weeklyLossLimit: doc.weeklyLossLimit,
      maxOpenPositions: doc.maxOpenPositions,
      autoPaused: Boolean(doc.autoPaused),
      autoCapital: doc.autoCapital ?? 0,
      maxAutoTradesPerDay: doc.maxAutoTradesPerDay ?? 0,
    };
  }

  async updateSettings(userId: string, updates: Partial<RiskSettings>): Promise<RiskSettings> {
    const uid = new Types.ObjectId(userId);
    const doc = await this.riskModel.findOneAndUpdate(
      { userId: uid },
      { $set: updates },
      { new: true, upsert: true },
    );
    return {
      capital: doc.capital,
      riskPerTradePercent: doc.riskPerTradePercent,
      dailyLossLimit: doc.dailyLossLimit,
      weeklyLossLimit: doc.weeklyLossLimit,
      maxOpenPositions: doc.maxOpenPositions,
      autoPaused: Boolean(doc.autoPaused),
      autoCapital: doc.autoCapital ?? 0,
      maxAutoTradesPerDay: doc.maxAutoTradesPerDay ?? 0,
    };
  }

  async getExposure(userId: string) {
    const settings = await this.getSettings(userId);
    const activeTrades = this.tradeModel
      ? await this.tradeModel.find({
          userId: new Types.ObjectId(userId),
          status: TradeStatus.ACTIVE,
        })
      : [];

    const openExposure = round2(
      activeTrades.reduce((acc, t) => acc + (t.actualEntry ?? t.plannedEntry) * t.quantity, 0),
    );
    const plannedRisk = round2(
      activeTrades.reduce(
        (acc, t) => acc + Math.abs((t.actualEntry ?? t.plannedEntry) - t.stopLoss) * t.quantity,
        0,
      ),
    );

    return {
      openPositions: activeTrades.length,
      maxOpenPositions: settings.maxOpenPositions,
      openExposure,
      capital: settings.capital,
      exposurePercent: settings.capital > 0 ? round2((openExposure / settings.capital) * 100) : 0,
      plannedRisk,
      dailyLossLimit: settings.dailyLossLimit,
      calculationVersion: 'capitalguard:v1',
      note: 'Reflects active account/tracking positions, not hypothetical orders.',
    };
  }

  calculatePositionSize(input: PositionSizeRequest): PositionSizeResponse {
    if (input.capital <= 0 || input.riskPercent <= 0 || input.entryPrice <= 0 || input.stopPrice <= 0) {
      throw new BadRequestException({
        code: 'INVALID_RISK_INPUT',
        message: 'Capital, riskPercent, entryPrice, and stopPrice must be greater than zero',
      });
    }

    const riskPerUnit = round2(Math.abs(input.entryPrice - input.stopPrice));
    if (riskPerUnit <= 0) {
      throw new BadRequestException({
        code: 'ZERO_STOP_DISTANCE',
        message: 'Entry price and stop price cannot be equal',
      });
    }

    const riskAmount = round2((input.capital * input.riskPercent) / 100);
    const warnings: string[] = [];
    const isDerivatives =
      input.instrumentType === InstrumentType.OPTIDX ||
      input.instrumentType === InstrumentType.OPTSTK ||
      input.instrumentType === InstrumentType.FUTIDX ||
      input.instrumentType === InstrumentType.FUTSTK;

    const lotSize = isDerivatives ? Math.max(1, Math.floor(input.lotSize ?? 1)) : 1;
    let rawUnits = Math.floor(riskAmount / riskPerUnit);
    if (input.availableCash !== undefined) {
      if (input.availableCash < 0) {
        throw new BadRequestException({
          code: 'INVALID_AVAILABLE_CASH',
          message: 'Available cash cannot be negative',
        });
      }
      rawUnits = Math.min(rawUnits, Math.floor(input.availableCash / input.entryPrice));
    }
    const quantity = isDerivatives ? Math.floor(rawUnits / lotSize) * lotSize : rawUnits;

    if (quantity === 0) {
      warnings.push(
        isDerivatives
          ? `Risk budget (${riskAmount}) is below 1 lot (${lotSize} units * ${riskPerUnit} risk/unit)`
          : 'Risk budget is smaller than 1 unit stop distance',
      );
    }

    if (input.riskPercent > 3) {
      warnings.push('Per-trade risk exceeds 3% of capital; consider reducing position size');
    }

    const estimatedExposure = round2(quantity * input.entryPrice);
    const estimatedRisk = round2(quantity * riskPerUnit);
    if (estimatedExposure > input.capital) {
      warnings.push('Estimated exposure exceeds allocated capital');
    }
    if (input.availableCash !== undefined && estimatedExposure > input.availableCash) {
      warnings.push('Quantity is capped by available cash');
    }

    return {
      riskAmount,
      riskPerUnit,
      quantity,
      estimatedExposure,
      estimatedRisk,
      cappedQuantity: quantity,
      warnings,
    };
  }

  calculateRiskReward(input: RiskRewardRequest): RiskRewardResponse {
    if (input.entryPrice <= 0 || input.stopPrice <= 0 || input.targetPrice <= 0) {
      throw new BadRequestException({
        code: 'INVALID_PRICE_INPUT',
        message: 'Entry, stop, and target prices must be positive',
      });
    }

    const riskPerUnit =
      input.direction === SetupDirection.BUY
        ? round2(input.entryPrice - input.stopPrice)
        : round2(input.stopPrice - input.entryPrice);

    const rewardPerUnit =
      input.direction === SetupDirection.BUY
        ? round2(input.targetPrice - input.entryPrice)
        : round2(input.entryPrice - input.targetPrice);

    if (riskPerUnit <= 0 || rewardPerUnit <= 0) {
      return {
        riskPerUnit: Math.max(0, riskPerUnit),
        rewardPerUnit: Math.max(0, rewardPerUnit),
        riskRewardRatio: 0,
        valid: false,
      };
    }

    return {
      riskPerUnit,
      rewardPerUnit,
      riskRewardRatio: round2(rewardPerUnit / riskPerUnit),
      valid: true,
    };
  }
}
