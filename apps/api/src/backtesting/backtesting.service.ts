import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { BacktestResultDto, BacktestTradeDto, SetupDirection } from '@atp/types';
import { BacktestJob, BacktestJobDocument } from '../database/schemas/backtest-job.schema';

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

@Injectable()
export class BacktestingService {
  constructor(
    @InjectModel(BacktestJob.name) private readonly backtestModel: Model<BacktestJobDocument>,
  ) {}

  simulateDeterministic(closes: number[], transactionCostPerTrade: number): {
    trades: BacktestTradeDto[];
    totalReturnPercent: number;
    maxDrawdownPercent: number;
    winRatePercent: number;
  } {
    const trades: BacktestTradeDto[] = [];
    const baseCapital = 100000;
    let equity = baseCapital;
    let peak = baseCapital;
    let maxDrawdown = 0;

    for (let i = 1; i + 2 < closes.length; i += 3) {
      const entry = closes[i];
      const exit = closes[i + 2];
      const qty = Math.floor(25000 / entry);
      const grossPnl = (exit - entry) * qty;
      const netPnl = round2(grossPnl - transactionCostPerTrade);
      equity = round2(equity + netPnl);
      if (equity > peak) peak = equity;
      const dd = ((peak - equity) / peak) * 100;
      if (dd > maxDrawdown) maxDrawdown = dd;

      trades.push({
        entryTime: `Bar-${i}`,
        exitTime: `Bar-${i + 2}`,
        side: SetupDirection.BUY,
        entryPrice: entry,
        exitPrice: exit,
        netPnl,
      });
    }

    const wins = trades.filter((t) => t.netPnl > 0).length;
    return {
      trades,
      totalReturnPercent: round2(((equity - baseCapital) / baseCapital) * 100),
      maxDrawdownPercent: round2(maxDrawdown),
      winRatePercent: trades.length > 0 ? round2((wins / trades.length) * 100) : 0,
    };
  }

  private toDto(doc: BacktestJobDocument): BacktestResultDto {
    return {
      id: doc._id.toString(),
      strategyName: doc.strategyName,
      symbol: doc.symbol,
      timeframe: doc.timeframe,
      totalReturnPercent: doc.totalReturnPercent,
      maxDrawdownPercent: doc.maxDrawdownPercent,
      winRatePercent: doc.winRatePercent,
      tradeCount: doc.tradeCount,
      transactionCostPerTrade: doc.transactionCostPerTrade,
      label: 'HISTORICAL_SIMULATION',
      disclaimer: 'Simulated historical performance does not predict or guarantee future results.',
      createdAt: (doc as unknown as { createdAt: Date }).createdAt?.toISOString() ?? new Date().toISOString(),
    };
  }

  async runBacktest(
    userId: string,
    payload: { strategyName: string; symbol: string; timeframe?: string; transactionCostPerTrade?: number },
  ): Promise<BacktestResultDto> {
    const cost = payload.transactionCostPerTrade ?? 40;
    const sampleCloses = [1250, 1258, 1265, 1272, 1264, 1260, 1268, 1280, 1295, 1288, 1296, 1310];
    const sim = this.simulateDeterministic(sampleCloses, cost);

    const doc = await this.backtestModel.create({
      userId: new Types.ObjectId(userId),
      strategyName: payload.strategyName.trim(),
      symbol: payload.symbol.toUpperCase().trim(),
      timeframe: payload.timeframe ?? '15m',
      totalReturnPercent: sim.totalReturnPercent,
      maxDrawdownPercent: sim.maxDrawdownPercent,
      winRatePercent: sim.winRatePercent,
      tradeCount: sim.trades.length,
      transactionCostPerTrade: cost,
      trades: sim.trades,
    });

    return this.toDto(doc);
  }

  async getBacktest(userId: string, id: string): Promise<BacktestResultDto> {
    if (!Types.ObjectId.isValid(id)) {
      throw new NotFoundException({ code: 'BACKTEST_NOT_FOUND', message: 'Backtest not found' });
    }
    const doc = await this.backtestModel.findOne({ _id: new Types.ObjectId(id), userId: new Types.ObjectId(userId) });
    if (!doc) {
      throw new NotFoundException({ code: 'BACKTEST_NOT_FOUND', message: 'Backtest not found' });
    }
    return this.toDto(doc);
  }

  async getTrades(userId: string, id: string): Promise<BacktestTradeDto[]> {
    if (!Types.ObjectId.isValid(id)) {
      throw new NotFoundException({ code: 'BACKTEST_NOT_FOUND', message: 'Backtest not found' });
    }
    const doc = await this.backtestModel.findOne({ _id: new Types.ObjectId(id), userId: new Types.ObjectId(userId) });
    if (!doc) {
      throw new NotFoundException({ code: 'BACKTEST_NOT_FOUND', message: 'Backtest not found' });
    }
    return doc.trades;
  }
}
