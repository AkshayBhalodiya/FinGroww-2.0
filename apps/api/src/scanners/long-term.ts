import { LongTermMetrics, LongTermZone } from '@atp/types';
import { round2 } from '../strategy/indicators';

const YEAR = 252;
const YEAR_MS = 365.25 * 86_400_000;
/** A one-day move this large in a listed F&O stock is more likely a bad adjustment than a price. */
const SUSPECT_MOVE = 0.4;

const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;
/** 0 at `worst`, 25 at `best`, a straight line between. */
const points = (value: number, worst: number, best: number) => Math.round(Math.max(0, Math.min(1, (value - worst) / (best - worst))) * 25);

export function longTermMetrics(bars: Array<{ time: Date; high: number; close: number }>): LongTermMetrics | null {
  if (bars.length <= YEAR) return null;
  const closes = bars.map((b) => b.close);
  const moves = closes.slice(1).map((close, i) => close / closes[i] - 1);
  if (moves.some((m) => Math.abs(m) > SUSPECT_MOVE)) return null;

  const end = closes.length - 1;
  const last = closes[end];
  const return1y = (last / closes[end - YEAR] - 1) * 100;
  const years = (bars[end].time.getTime() - bars[0].time.getTime()) / YEAR_MS;
  const cagr = years >= 2 ? ((last / closes[0]) ** (1 / years) - 1) * 100 : null;
  const high52 = Math.max(...bars.slice(-YEAR).map((b) => b.high));
  const offHigh = (last / high52 - 1) * 100;
  const average200 = mean(closes.slice(-200));
  const aboveAverage = (last / average200 - 1) * 100;

  const logs = moves.slice(-YEAR).map((m) => Math.log(1 + m));
  const centre = mean(logs);
  const volatility = Math.sqrt(mean(logs.map((r) => (r - centre) ** 2)) * YEAR) * 100;

  let peak = closes[0];
  let worst = 0;
  for (const close of closes) {
    peak = Math.max(peak, close);
    worst = Math.min(worst, close / peak - 1);
  }
  const maxDrawdown = worst * 100;

  const parts = {
    trend: (last > average200 ? 15 : 0) + (mean(closes.slice(-50)) > average200 ? 10 : 0),
    growth: points(cagr ?? return1y, -10, 30),
    steadiness: points(volatility, 50, 20),
    drawdown: points(maxDrawdown, -60, -15),
  };
  const zone: LongTermZone = aboveAverage < 0 ? 'BELOW_AVERAGE' : offHigh > -5 ? 'NEAR_HIGH' : 'PULLBACK';

  return {
    lastPrice: round2(last),
    return1y: round2(return1y),
    cagr: cagr === null ? null : round2(cagr),
    years: Math.round(years * 10) / 10,
    high52: round2(high52),
    offHigh: round2(offHigh),
    aboveAverage: round2(aboveAverage),
    volatility: round2(volatility),
    maxDrawdown: round2(maxDrawdown),
    score: parts.trend + parts.growth + parts.steadiness + parts.drawdown,
    parts,
    zone,
  };
}
