import { PresetScreenerRow, ScreenerGroup, ScreenerTier } from '@atp/types';
import { EodRow } from './eod-screener';

/** Symbols screened (Phase 2 D2). Prices and volumes come from stored daily bars, never from this list. */
export const UNIVERSE: string[] = ['RELIANCE', 'TCS', 'HDFCBANK', 'ICICIBANK', 'SBIN', 'INFY', 'ITC', 'COALINDIA', 'HINDUNILVR', 'BAJFINANCE', 'TITAN', 'DIXON', 'IRCTC', 'HAL', 'PIDILITIND', 'ASIANPAINT', 'TATAMOTORS', 'NESTLEIND', 'ZOMATO', 'VEDL'];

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
  { id: 'high-dividend-yield', name: 'High Dividend Yield', group: 'SIGNAL', tier: 'FREE', description: 'Dividend yield of 3% or more.', requires: 'FUNDAMENTALS' },
  { id: 'monopoly', name: 'Monopoly Stocks', group: 'GROWTH', tier: 'PREMIUM', description: 'Market leaders with ROE above 20%.', requires: 'FUNDAMENTALS' },
  { id: 'value-investing', name: 'Value Investing', group: 'GROWTH', tier: 'PREMIUM', description: 'Low PE, high ROE, low debt.', requires: 'FUNDAMENTALS' },
  { id: 'blue-chips', name: 'Best of Blue Chips', group: 'GROWTH', tier: 'FREE', description: 'Large caps (>Rs 3 lakh Cr) with ROE above 15%.', requires: 'FUNDAMENTALS' },
  { id: 'multibagger', name: 'Multibagger Suspects', group: 'GROWTH', tier: 'PREMIUM', description: '3y revenue growth above 20% with healthy ROE.', requires: 'FUNDAMENTALS' },
];

export function toRow(r: EodRow, def: PresetDefinition): PresetScreenerRow {
  return { symbol: r.symbol, lastPrice: r.close, changePercent: r.changePercent, metric: def.metricRow ? def.metricRow(r) : '' };
}
