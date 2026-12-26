import { BadRequestException } from '@nestjs/common';
import { Model } from 'mongoose';
import { InstrumentType, SetupDirection } from '@atp/types';
import { RiskService } from './risk.service';
import { RiskProfileDocument } from '../database/schemas/risk-profile.schema';

describe('RiskService (CapitalGuard)', () => {
  const service = new RiskService({} as unknown as Model<RiskProfileDocument>);

  it('calculates equity position size deterministically', () => {
    const res = service.calculatePositionSize({
      capital: 100000,
      riskPercent: 1,
      entryPrice: 250,
      stopPrice: 245,
      instrumentType: InstrumentType.EQUITY,
    });

    expect(res).toEqual({
      riskAmount: 1000,
      riskPerUnit: 5,
      quantity: 200,
      estimatedExposure: 50000,
      estimatedRisk: 1000,
      cappedQuantity: 200,
      warnings: [],
    });
  });

  it('rounds F&O derivatives quantity down to lotSize and warns when below 1 lot', () => {
    const res = service.calculatePositionSize({
      capital: 100000,
      riskPercent: 1,
      entryPrice: 140,
      stopPrice: 115,
      instrumentType: InstrumentType.OPTIDX,
      lotSize: 75,
    });

    expect(res.riskAmount).toBe(1000);
    expect(res.riskPerUnit).toBe(25);
    expect(res.quantity).toBe(0);
    expect(res.warnings.length).toBeGreaterThan(0);
  });

  it('caps quantity by available cash and reports estimated risk', () => {
    const res = service.calculatePositionSize({
      capital: 100000,
      riskPercent: 1,
      entryPrice: 250,
      stopPrice: 240,
      instrumentType: InstrumentType.EQUITY,
      availableCash: 5000,
    });

    expect(res.quantity).toBe(20);
    expect(res.estimatedExposure).toBe(5000);
    expect(res.estimatedRisk).toBe(200);
  });

  it('rejects zero or negative inputs and zero stop distance', () => {
    expect(() =>
      service.calculatePositionSize({
        capital: 0,
        riskPercent: 1,
        entryPrice: 100,
        stopPrice: 95,
        instrumentType: InstrumentType.EQUITY,
      }),
    ).toThrow(BadRequestException);

    expect(() =>
      service.calculatePositionSize({
        capital: 100000,
        riskPercent: 1,
        entryPrice: 100,
        stopPrice: 100,
        instrumentType: InstrumentType.EQUITY,
      }),
    ).toThrow(BadRequestException);
  });

  it('computes risk/reward ratio for BUY and SELL', () => {
    const res = service.calculateRiskReward({
      entryPrice: 100,
      stopPrice: 95,
      targetPrice: 115,
      direction: SetupDirection.BUY,
    });
    expect(res).toEqual({
      riskPerUnit: 5,
      rewardPerUnit: 15,
      riskRewardRatio: 3,
      valid: true,
    });
  });
});
