import { SetupDirection } from '@atp/types';
import { evaluateRadarGates, RadarGateInput } from './radar-gates';

function baseInput(overrides: Partial<RadarGateInput> = {}): RadarGateInput {
  return {
    direction: SetupDirection.BUY,
    price: 1000,
    ema20: 985,
    atr: 15,
    rsi: 60,
    macdHist: 3,
    target1: 1030,
    stopLoss: 975,
    recentHigh20: 1050,
    recentLow20: 950,
    lastBarRange: 18,
    ...overrides,
  };
}

describe('evaluateRadarGates', () => {
  it('passes healthy trend setup', () => {
    expect(evaluateRadarGates(baseInput())).toEqual({ passed: true });
  });

  it('rejects RSI_EXHAUSTED on overbought BUY or oversold SELL', () => {
    expect(evaluateRadarGates(baseInput({ rsi: 78 })).gate).toBe('RSI_EXHAUSTED');
    expect(evaluateRadarGates(baseInput({ direction: SetupDirection.SELL, price: 980, ema20: 995, rsi: 22, macdHist: -3, target1: 950, stopLoss: 1005 })).gate).toBe('RSI_EXHAUSTED');
  });

  it('rejects CLIMAX_EXTENDED when stretched >2.5x ATR from EMA20', () => {
    expect(evaluateRadarGates(baseInput({ price: 1030, ema20: 985, atr: 15, recentHigh20: 1080 })).gate).toBe('CLIMAX_EXTENDED');
  });

  it('rejects CHART_RESISTANCE_AHEAD when 20-bar high blocks T1', () => {
    expect(evaluateRadarGates(baseInput({ recentHigh20: 1005, target1: 1030 })).gate).toBe('CHART_RESISTANCE_AHEAD');
  });

  it('rejects MACD_OPPOSING and LOW_VOLATILITY', () => {
    expect(evaluateRadarGates(baseInput({ macdHist: -5 })).gate).toBe('MACD_OPPOSING');
    expect(evaluateRadarGates(baseInput({ atr: 2 })).gate).toBe('LOW_VOLATILITY');
  });
});
