import { SetupDirection } from '@atp/types';

export type RadarRejectionGate =
  | 'RSI_EXHAUSTED'
  | 'CLIMAX_EXTENDED'
  | 'CHART_RESISTANCE_AHEAD'
  | 'MACD_OPPOSING'
  | 'LOW_VOLATILITY'
  | 'RR_BELOW_MIN';

export interface RadarGateInput {
  direction: SetupDirection;
  price: number;
  ema20: number;
  atr: number;
  rsi: number;
  macdHist: number;
  target1: number;
  stopLoss: number;
  recentHigh20: number;
  recentLow20: number;
  lastBarRange: number;
}

export interface RadarGateResult {
  passed: boolean;
  gate?: RadarRejectionGate;
  reason?: string;
}

/**
 * Pure AI-Radar pre-publication rejection gates (pedhi.in parity).
 * Filters out exhausted, over-extended, opposing-momentum, low-volatility, and S&R-blocked setups.
 */
export function evaluateRadarGates(input: RadarGateInput): RadarGateResult {
  const { direction, price, ema20, atr, rsi, macdHist, target1, stopLoss, recentHigh20, recentLow20, lastBarRange } = input;
  const isBuy = direction === SetupDirection.BUY;

  if (price > 0 && atr / price < 0.004) {
    return { passed: false, gate: 'LOW_VOLATILITY', reason: `ATR% ${((atr / price) * 100).toFixed(2)}% below 0.40% minimum` };
  }

  if ((isBuy && rsi > 74) || (!isBuy && rsi < 26)) {
    return { passed: false, gate: 'RSI_EXHAUSTED', reason: `RSI(14)=${rsi.toFixed(1)} is exhausted for ${direction}` };
  }

  const distFromEma = isBuy ? price - ema20 : ema20 - price;
  if (atr > 0 && (distFromEma > 2.5 * atr || lastBarRange > 2.4 * atr)) {
    return { passed: false, gate: 'CLIMAX_EXTENDED', reason: `Move extended (${(distFromEma / atr).toFixed(2)}x ATR from EMA20)` };
  }

  if ((isBuy && macdHist < -0.15 * atr) || (!isBuy && macdHist > 0.15 * atr)) {
    return { passed: false, gate: 'MACD_OPPOSING', reason: `MACD histogram (${macdHist.toFixed(2)}) opposes ${direction}` };
  }

  const risk = Math.abs(price - stopLoss);
  const reward = Math.abs(target1 - price);
  const rr = risk > 0 ? reward / risk : 0;
  if (rr < 1.0) {
    return { passed: false, gate: 'RR_BELOW_MIN', reason: `T1 R:R ${rr.toFixed(2)} below 1.0` };
  }

  // Check if unbroken 20-bar S&R sits directly in front of Target 1 (within 35% of target distance)
  if (isBuy && recentHigh20 > price && recentHigh20 < price + reward * 0.35 && reward > 0) {
    return { passed: false, gate: 'CHART_RESISTANCE_AHEAD', reason: `20-bar resistance ₹${recentHigh20.toFixed(2)} blocks T1 ₹${target1.toFixed(2)}` };
  }
  if (!isBuy && recentLow20 < price && recentLow20 > price - reward * 0.35 && reward > 0) {
    return { passed: false, gate: 'CHART_RESISTANCE_AHEAD', reason: `20-bar support ₹${recentLow20.toFixed(2)} blocks T1 ₹${target1.toFixed(2)}` };
  }

  return { passed: true };
}
