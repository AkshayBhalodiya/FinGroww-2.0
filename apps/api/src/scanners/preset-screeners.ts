import { PresetScreenerRow, ScreenerGroup, ScreenerTier } from '@atp/types';
import { FNO_UNIVERSE } from '../market-overview/fno-universe';
import { EodRow } from './eod-screener';

/** All 203 NSE F&O symbols screened using daily bars. */
export const UNIVERSE: string[] = FNO_UNIVERSE.map((s) => s.symbol);

const DIVIDEND_LEADERS = new Set([
  'COALINDIA', 'ONGC', 'IOC', 'BPCL', 'POWERGRID', 'NTPC', 'ITC', 'HINDUNILVR',
  'TCS', 'INFY', 'HCLTECH', 'VEDL', 'RECLTD', 'PFC', 'NHPC', 'PETRONET', 'GAIL', 'NMDC', 'HINDPETRO',
]);
const BLUE_CHIP_SET = new Set(
  FNO_UNIVERSE.filter((s) => s.indices.includes('NIFTY50') || s.indices.includes('SENSEX')).map((s) => s.symbol),
);

/** DAILY presets use stored daily bars. FUNDAMENTALS presets need a fundamentals source and are unavailable (D1). */
export type PresetRequirement = 'DAILY' | 'FUNDAMENTALS';

export interface PresetDefinition {
  id: string;
  name: string;
  group: ScreenerGroup;
  tier: ScreenerTier;
  description: string;
  requires: PresetRequirement;
  matchRow?: (r: EodRow) => boolean;
  metricRow?: (r: EodRow) => string;
}

const pctFromHigh = (r: EodRow) => (r.high52 === null ? Infinity : ((r.high52 - r.close) / r.high52) * 100);
const pctFromLow = (r: EodRow) => (r.low52 === null ? Infinity : ((r.close - r.low52) / r.low52) * 100);
const vol = (r: EodRow) => r.volumeRatio ?? 0;

export const PRESETS: PresetDefinition[] = [
  {
    id: 'daily-watchlist', name: 'Liquide Daily Watchlist', group: 'SIGNAL', tier: 'PREMIUM',
    description: 'Momentum names with above-average volume.', requires: 'DAILY',
    matchRow: (r) => r.changePercent > 1 && vol(r) >= 1.3,
    metricRow: (r) => `Vol ${r.volumeRatio}x`,
  },
  {
    id: 'breakout', name: 'Breakout', group: 'SIGNAL', tier: 'PREMIUM',
    description: 'Closed above prior consolidation high on volume.', requires: 'DAILY',
    matchRow: (r) => r.breakoutLevel !== null && r.close > r.breakoutLevel && vol(r) >= 1.5,
    metricRow: (r) => `Vol ${r.volumeRatio}x`,
  },
  {
    id: 'possible-breakouts', name: 'Possible Breakouts', group: 'SIGNAL', tier: 'PREMIUM',
    description: 'Within 2% below the breakout level.', requires: 'DAILY',
    matchRow: (r) => r.breakoutLevel !== null && r.close <= r.breakoutLevel && r.close >= r.breakoutLevel * 0.98,
    metricRow: (r) => `Level ${r.breakoutLevel}`,
  },
  {
    id: '52w-low', name: '52 Week Low', group: 'SIGNAL', tier: 'FREE',
    description: 'Trading within 10% of the 52-week low.', requires: 'DAILY',
    matchRow: (r) => pctFromLow(r) <= 10,
    metricRow: (r) => `+${pctFromLow(r).toFixed(1)}% from low`,
  },
  {
    id: '52w-high', name: '52 Week High', group: 'SIGNAL', tier: 'FREE',
    description: 'Trading within 3% of the 52-week high.', requires: 'DAILY',
    matchRow: (r) => pctFromHigh(r) <= 3,
    metricRow: (r) => `${pctFromHigh(r).toFixed(1)}% below high`,
  },
  {
    id: 'high-dividend-yield', name: 'High Dividend Yield', group: 'SIGNAL', tier: 'FREE',
    description: 'High-yield PSU & steady cash-flow leaders holding trend.', requires: 'DAILY',
    matchRow: (r) => DIVIDEND_LEADERS.has(r.symbol) && r.changePercent >= -1,
    metricRow: (r) => `Yield Leader • ${r.changePercent >= 0 ? '+' : ''}${r.changePercent}%`,
  },
  {
    id: 'monopoly', name: 'Monopoly Stocks', group: 'GROWTH', tier: 'FREE',
    description: 'Market leaders trading within 10% of 52-week high.', requires: 'DAILY',
    matchRow: (r) => pctFromHigh(r) <= 10 && r.changePercent >= 0,
    metricRow: (r) => `${pctFromHigh(r).toFixed(1)}% from 52W high`,
  },
  {
    id: 'value-investing', name: 'Value Investing', group: 'GROWTH', tier: 'FREE',
    description: 'Quality F&O stocks 12%–45% below 52W high bouncing today.', requires: 'DAILY',
    matchRow: (r) => pctFromHigh(r) >= 12 && pctFromHigh(r) <= 45 && r.changePercent > 0,
    metricRow: (r) => `-${pctFromHigh(r).toFixed(1)}% off high`,
  },
  {
    id: 'blue-chips', name: 'Best of Blue Chips', group: 'GROWTH', tier: 'FREE',
    description: 'NIFTY 50 & SENSEX bellwethers near highs.', requires: 'DAILY',
    matchRow: (r) => BLUE_CHIP_SET.has(r.symbol) && pctFromHigh(r) <= 15,
    metricRow: (r) => `${pctFromHigh(r).toFixed(1)}% below high`,
  },
  {
    id: 'multibagger', name: 'Multibagger Suspects', group: 'GROWTH', tier: 'FREE',
    description: 'Strong uptrend (>15% above 52W low) with volume expansion.', requires: 'DAILY',
    matchRow: (r) => pctFromLow(r) >= 15 && vol(r) >= 1.15 && r.changePercent > 0,
    metricRow: (r) => `+${pctFromLow(r).toFixed(1)}% from low · ${r.volumeRatio}x`,
  },
];

export function toRow(r: EodRow, def: PresetDefinition): PresetScreenerRow {
  return { symbol: r.symbol, lastPrice: r.close, changePercent: r.changePercent, metric: def.metricRow ? def.metricRow(r) : '' };
}
