import { PresetScreenerRow, ScreenerGroup, ScreenerTier } from '@atp/types';

/** Sample universe used until a licensed fundamentals/price feed is wired. Labelled CURATED_MVP_FEED in responses. */
export interface UniverseStock {
  symbol: string;
  lastPrice: number;
  changePercent: number;
  high52: number;
  low52: number;
  dividendYield: number;
  pe: number;
  roe: number;
  debtToEquity: number;
  revenueGrowth3y: number;
  marketCapCr: number;
  rsi14: number;
  volumeRatio: number;
  /** Prior consolidation high; close above it with volume = breakout. */
  breakoutLevel: number;
  marketLeader: boolean;
}

export const UNIVERSE: UniverseStock[] = [
  { symbol: 'RELIANCE', lastPrice: 1298.5, changePercent: 2.15, high52: 1345, low52: 1114, dividendYield: 0.4, pe: 24, roe: 9, debtToEquity: 0.4, revenueGrowth3y: 11, marketCapCr: 1757000, rsi14: 61.4, volumeRatio: 1.85, breakoutLevel: 1290, marketLeader: true },
  { symbol: 'TCS', lastPrice: 4185, changePercent: 1.22, high52: 4592, low52: 3591, dividendYield: 1.6, pe: 29, roe: 51, debtToEquity: 0.05, revenueGrowth3y: 12, marketCapCr: 1514000, rsi14: 58.9, volumeRatio: 1.31, breakoutLevel: 4210, marketLeader: true },
  { symbol: 'HDFCBANK', lastPrice: 1742.8, changePercent: -0.94, high52: 1880, low52: 1363, dividendYield: 1.1, pe: 19, roe: 16, debtToEquity: 6.5, revenueGrowth3y: 17, marketCapCr: 1330000, rsi14: 43.2, volumeRatio: 1.15, breakoutLevel: 1800, marketLeader: true },
  { symbol: 'ICICIBANK', lastPrice: 1312.4, changePercent: 1.64, high52: 1362, low52: 1050, dividendYield: 0.8, pe: 18, roe: 17, debtToEquity: 6.1, revenueGrowth3y: 19, marketCapCr: 935000, rsi14: 64.2, volumeRatio: 1.42, breakoutLevel: 1305, marketLeader: true },
  { symbol: 'SBIN', lastPrice: 824.15, changePercent: -0.68, high52: 912, low52: 680, dividendYield: 1.8, pe: 10, roe: 18, debtToEquity: 7.2, revenueGrowth3y: 15, marketCapCr: 735000, rsi14: 46.5, volumeRatio: 0.92, breakoutLevel: 860, marketLeader: true },
  { symbol: 'INFY', lastPrice: 1889.3, changePercent: -0.41, high52: 2006, low52: 1358, dividendYield: 2.4, pe: 27, roe: 32, debtToEquity: 0.08, revenueGrowth3y: 10, marketCapCr: 785000, rsi14: 49.1, volumeRatio: 1.05, breakoutLevel: 1950, marketLeader: false },
  { symbol: 'ITC', lastPrice: 412.6, changePercent: 0.35, high52: 499, low52: 399, dividendYield: 3.4, pe: 25, roe: 28, debtToEquity: 0.01, revenueGrowth3y: 9, marketCapCr: 516000, rsi14: 38.4, volumeRatio: 0.88, breakoutLevel: 440, marketLeader: true },
  { symbol: 'COALINDIA', lastPrice: 392.2, changePercent: 0.8, high52: 544, low52: 349, dividendYield: 5.6, pe: 7.5, roe: 40, debtToEquity: 0.05, revenueGrowth3y: 13, marketCapCr: 241000, rsi14: 41.7, volumeRatio: 0.97, breakoutLevel: 410, marketLeader: true },
  { symbol: 'HINDUNILVR', lastPrice: 2410, changePercent: -0.2, high52: 2750, low52: 2171, dividendYield: 1.9, pe: 52, roe: 20, debtToEquity: 0.03, revenueGrowth3y: 6, marketCapCr: 566000, rsi14: 44.9, volumeRatio: 0.8, breakoutLevel: 2500, marketLeader: true },
  { symbol: 'BAJFINANCE', lastPrice: 1010.5, changePercent: 2.9, high52: 1018, low52: 645, dividendYield: 0.5, pe: 31, roe: 19, debtToEquity: 3.4, revenueGrowth3y: 28, marketCapCr: 628000, rsi14: 72.3, volumeRatio: 2.2, breakoutLevel: 985, marketLeader: false },
  { symbol: 'TITAN', lastPrice: 3560, changePercent: 1.1, high52: 3886, low52: 2882, dividendYield: 0.3, pe: 85, roe: 30, debtToEquity: 1.1, revenueGrowth3y: 24, marketCapCr: 316000, rsi14: 55.2, volumeRatio: 1.2, breakoutLevel: 3600, marketLeader: false },
  { symbol: 'DIXON', lastPrice: 16850, changePercent: 3.4, high52: 17100, low52: 8200, dividendYield: 0.03, pe: 95, roe: 35, debtToEquity: 0.2, revenueGrowth3y: 62, marketCapCr: 101000, rsi14: 74.1, volumeRatio: 2.6, breakoutLevel: 16500, marketLeader: false },
  { symbol: 'IRCTC', lastPrice: 720.4, changePercent: 0.6, high52: 1138, low52: 655, dividendYield: 0.9, pe: 41, roe: 38, debtToEquity: 0.0, revenueGrowth3y: 21, marketCapCr: 57600, rsi14: 33.8, volumeRatio: 0.9, breakoutLevel: 760, marketLeader: true },
  { symbol: 'HAL', lastPrice: 4120, changePercent: 2.05, high52: 5675, low52: 3046, dividendYield: 0.8, pe: 33, roe: 29, debtToEquity: 0.0, revenueGrowth3y: 16, marketCapCr: 275000, rsi14: 52.6, volumeRatio: 1.7, breakoutLevel: 4100, marketLeader: true },
  { symbol: 'PIDILITIND', lastPrice: 2985, changePercent: 0.15, high52: 3415, low52: 2674, dividendYield: 0.6, pe: 70, roe: 24, debtToEquity: 0.02, revenueGrowth3y: 12, marketCapCr: 152000, rsi14: 47.3, volumeRatio: 0.85, breakoutLevel: 3050, marketLeader: true },
  { symbol: 'ASIANPAINT', lastPrice: 2270, changePercent: -1.1, high52: 3394, low52: 2124, dividendYield: 1.3, pe: 55, roe: 25, debtToEquity: 0.07, revenueGrowth3y: 8, marketCapCr: 217000, rsi14: 31.5, volumeRatio: 1.4, breakoutLevel: 2400, marketLeader: true },
  { symbol: 'TATAMOTORS', lastPrice: 662, changePercent: -1.9, high52: 1179, low52: 535, dividendYield: 0.8, pe: 8, roe: 25, debtToEquity: 0.9, revenueGrowth3y: 18, marketCapCr: 243000, rsi14: 36.2, volumeRatio: 1.6, breakoutLevel: 700, marketLeader: false },
  { symbol: 'NESTLEIND', lastPrice: 1245, changePercent: 0.9, high52: 1389, low52: 1055, dividendYield: 1.2, pe: 70, roe: 105, debtToEquity: 0.3, revenueGrowth3y: 11, marketCapCr: 120000, rsi14: 57.8, volumeRatio: 1.0, breakoutLevel: 1240, marketLeader: true },
  { symbol: 'ZOMATO', lastPrice: 285, changePercent: 4.2, high52: 304, low52: 146, dividendYield: 0, pe: 110, roe: 6, debtToEquity: 0.0, revenueGrowth3y: 68, marketCapCr: 275000, rsi14: 69.5, volumeRatio: 2.4, breakoutLevel: 280, marketLeader: false },
  { symbol: 'VEDL', lastPrice: 438, changePercent: -0.5, high52: 526, low52: 255, dividendYield: 9.8, pe: 12, roe: 33, debtToEquity: 1.3, revenueGrowth3y: 5, marketCapCr: 171000, rsi14: 48.8, volumeRatio: 1.1, breakoutLevel: 470, marketLeader: false },
];

export interface PresetDefinition {
  id: string;
  name: string;
  group: ScreenerGroup;
  tier: ScreenerTier;
  description: string;
  match: (s: UniverseStock) => boolean;
  metric: (s: UniverseStock) => string;
}

const pctFromHigh = (s: UniverseStock) => ((s.high52 - s.lastPrice) / s.high52) * 100;
const pctFromLow = (s: UniverseStock) => ((s.lastPrice - s.low52) / s.low52) * 100;

export const PRESETS: PresetDefinition[] = [
  { id: 'daily-watchlist', name: 'Liquide Daily Watchlist', group: 'SIGNAL', tier: 'PREMIUM', description: 'Momentum names with above-average volume.', match: (s) => s.changePercent > 1 && s.volumeRatio >= 1.3, metric: (s) => `Vol ${s.volumeRatio}x` },
  { id: 'breakout', name: 'Breakout', group: 'SIGNAL', tier: 'PREMIUM', description: 'Closed above prior consolidation high on volume.', match: (s) => s.lastPrice > s.breakoutLevel && s.volumeRatio >= 1.5, metric: (s) => `Above ${s.breakoutLevel}` },
  { id: 'possible-breakouts', name: 'Possible Breakouts', group: 'SIGNAL', tier: 'PREMIUM', description: 'Within 2% below the breakout level.', match: (s) => s.lastPrice <= s.breakoutLevel && s.lastPrice >= s.breakoutLevel * 0.98, metric: (s) => `${(((s.breakoutLevel - s.lastPrice) / s.breakoutLevel) * 100).toFixed(1)}% to trigger` },
  { id: '52w-low', name: '52 Week Low', group: 'SIGNAL', tier: 'FREE', description: 'Trading within 10% of the 52-week low.', match: (s) => pctFromLow(s) <= 10, metric: (s) => `+${pctFromLow(s).toFixed(1)}% from low` },
  { id: '52w-high', name: '52 Week High', group: 'SIGNAL', tier: 'FREE', description: 'Trading within 3% of the 52-week high.', match: (s) => pctFromHigh(s) <= 3, metric: (s) => `${pctFromHigh(s).toFixed(1)}% below high` },
  { id: 'high-dividend-yield', name: 'High Dividend Yield', group: 'SIGNAL', tier: 'FREE', description: 'Dividend yield of 3% or more.', match: (s) => s.dividendYield >= 3, metric: (s) => `${s.dividendYield}% yield` },
  { id: 'monopoly', name: 'Monopoly Stocks', group: 'GROWTH', tier: 'PREMIUM', description: 'Market leaders with ROE above 20%.', match: (s) => s.marketLeader && s.roe > 20, metric: (s) => `ROE ${s.roe}%` },
  { id: 'value-investing', name: 'Value Investing', group: 'GROWTH', tier: 'PREMIUM', description: 'Low PE, high ROE, low debt.', match: (s) => s.pe < 20 && s.roe > 15 && s.debtToEquity < 1, metric: (s) => `PE ${s.pe}` },
  { id: 'blue-chips', name: 'Best of Blue Chips', group: 'GROWTH', tier: 'FREE', description: 'Large caps (>Rs 3 lakh Cr) with ROE above 15%.', match: (s) => s.marketCapCr > 300000 && s.roe > 15, metric: (s) => `MCap ${Math.round(s.marketCapCr / 1000)}k Cr` },
  { id: 'multibagger', name: 'Multibagger Suspects', group: 'GROWTH', tier: 'PREMIUM', description: '3y revenue growth above 20% with healthy ROE.', match: (s) => s.revenueGrowth3y > 20 && s.roe > 10, metric: (s) => `Rev CAGR ${s.revenueGrowth3y}%` },
];

export function toRow(s: UniverseStock, def: PresetDefinition): PresetScreenerRow {
  return { symbol: s.symbol, lastPrice: s.lastPrice, changePercent: s.changePercent, metric: def.metric(s) };
}
