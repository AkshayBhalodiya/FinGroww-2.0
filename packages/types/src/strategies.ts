import type { OptionStrikeRow, PayoffLegInput } from './phase2';
import { OptionType, SetupDirection } from './trading';

export type StrategyTemplate =
  | 'LONG_CALL' | 'LONG_PUT' | 'BULL_CALL_SPREAD' | 'BEAR_PUT_SPREAD'
  | 'LONG_STRADDLE' | 'SHORT_STRANGLE' | 'IRON_CONDOR';

type Leg = [side: 'BUY' | 'SELL', type: 'CE' | 'PE', strikesFromAtm: number];

export const STRATEGY_TEMPLATES: Array<{ value: StrategyTemplate; label: string; view: string; legs: Leg[] }> = [
  { value: 'LONG_CALL', label: 'Long call', view: 'Expect a rise', legs: [['BUY', 'CE', 0]] },
  { value: 'LONG_PUT', label: 'Long put', view: 'Expect a fall', legs: [['BUY', 'PE', 0]] },
  { value: 'BULL_CALL_SPREAD', label: 'Bull call spread', view: 'Expect a moderate rise', legs: [['BUY', 'CE', 0], ['SELL', 'CE', 2]] },
  { value: 'BEAR_PUT_SPREAD', label: 'Bear put spread', view: 'Expect a moderate fall', legs: [['BUY', 'PE', 0], ['SELL', 'PE', -2]] },
  { value: 'LONG_STRADDLE', label: 'Long straddle', view: 'Expect a big move either way', legs: [['BUY', 'CE', 0], ['BUY', 'PE', 0]] },
  { value: 'SHORT_STRANGLE', label: 'Short strangle', view: 'Expect a range; loss can be unlimited', legs: [['SELL', 'CE', 2], ['SELL', 'PE', -2]] },
  { value: 'IRON_CONDOR', label: 'Iron condor', view: 'Expect a range, with limited loss', legs: [['SELL', 'CE', 2], ['BUY', 'CE', 4], ['SELL', 'PE', -2], ['BUY', 'PE', -4]] },
];

/** Used when a calculated chain names no lot size. */
const FALLBACK_LOTS: Record<string, number> = { NIFTY: 65, BANKNIFTY: 30, FINNIFTY: 60, MIDCPNIFTY: 120 };

/** Units in one lot of the chain's contracts. */
export function chainLotSize(chain: { underlying: string; lotSize?: number }): number {
  return chain.lotSize && chain.lotSize > 1 ? chain.lotSize : (FALLBACK_LOTS[chain.underlying] ?? 1);
}

/** Legs priced from the chain. null when the chain lacks a needed strike or premium. */
export function buildStrategy(
  template: StrategyTemplate,
  strikes: OptionStrikeRow[],
  spot: number,
  lotSize: number,
  lots: number,
): PayoffLegInput[] | null {
  const rows = [...strikes].sort((a, b) => a.strike - b.strike);
  const atm = rows.reduce((best, row, i) => (Math.abs(row.strike - spot) < Math.abs(rows[best].strike - spot) ? i : best), 0);
  const legs: PayoffLegInput[] = [];
  for (const [side, type, offset] of STRATEGY_TEMPLATES.find((t) => t.value === template)!.legs) {
    const row = rows[atm + offset];
    const premium = type === 'CE' ? row?.ce?.ltp : row?.pe?.ltp;
    if (!row || premium === undefined) return null;
    legs.push({
      optionType: type === 'CE' ? OptionType.CE : OptionType.PE,
      side: side === 'BUY' ? SetupDirection.BUY : SetupDirection.SELL,
      strike: row.strike,
      premium,
      lots,
      lotSize,
    });
  }
  return legs;
}

export interface LabStatsDto {
  trades: number;
  winRate: number;
  /** Average net profit per trade, as a multiple of the money risked. */
  avgR: number;
  profitFactor: number | null;
  maxDrawdownR: number;
}

export interface LabPortfolioDto {
  from: string;
  capital: number;
  finalValue: number;
  cagrPercent: number;
  maxDrawdownPercent: number;
  tradesTaken: number;
  /** The same money left in NIFTY over the same days, without charges or dividends. */
  niftyFinalValue: number;
  niftyCagrPercent: number;
  niftyMaxDrawdownPercent: number;
}

export interface LabStrategyResultDto {
  id: string;
  name: string;
  horizon: 'INTRADAY' | 'SWING' | 'LONG_TERM';
  rules: string;
  /** Trades from this date form the newer period. */
  splitDate: string;
  passed: boolean;
  /** Passed and used by auto-trade. */
  tradable: boolean;
  reasons: string[];
  all: LabStatsDto;
  older: LabStatsDto;
  newer: LabStatsDto;
  years?: Array<{ year: number; trades: number; avgR: number }>;
  /** Daily strategies only. */
  portfolio?: LabPortfolioDto | null;
}

export interface LabSignalDto {
  strategyId: string;
  strategyName: string;
  symbol: string;
  close: number;
  stop: number;
  barDate: string;
}

export interface StrategyLabDto {
  running: boolean;
  error?: string;
  ranAt?: string;
  symbols: number;
  results: LabStrategyResultDto[];
  signals: LabSignalDto[];
}
