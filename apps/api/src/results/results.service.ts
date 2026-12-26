import { Injectable } from '@nestjs/common';
import { QuarterlyResultDto } from '@atp/types';

const DAY = 86400000;

interface Seed {
  symbol: string;
  company: string;
  offsetDays: number;
  fin?: { revenueCr: number; patCr: number; revenueYoY: number; patYoY: number; estPatYoY: number };
}

/** Sample Q3 FY27 results calendar (dates relative to today). Replace with exchange filings. */
const SEED: Seed[] = [
  { symbol: 'TCS', company: 'Tata Consultancy Services', offsetDays: 5 },
  { symbol: 'INFY', company: 'Infosys', offsetDays: 8 },
  { symbol: 'HDFCBANK', company: 'HDFC Bank', offsetDays: 12 },
  { symbol: 'ICICIBANK', company: 'ICICI Bank', offsetDays: 15 },
  { symbol: 'RELIANCE', company: 'Reliance Industries', offsetDays: 22 },
  { symbol: 'ITC', company: 'ITC', offsetDays: -3, fin: { revenueCr: 19800, patCr: 5100, revenueYoY: 8.4, patYoY: 9.8, estPatYoY: 8.0 } },
  { symbol: 'COALINDIA', company: 'Coal India', offsetDays: -6, fin: { revenueCr: 36300, patCr: 8400, revenueYoY: 3.1, patYoY: -2.2, estPatYoY: 4.0 } },
  { symbol: 'NESTLEIND', company: 'Nestle India', offsetDays: -9, fin: { revenueCr: 5300, patCr: 930, revenueYoY: 6.0, patYoY: 7.1, estPatYoY: 7.0 } },
];

export function verdictFor(patYoY: number, estPatYoY: number): 'BEAT' | 'INLINE' | 'MISS' {
  const diff = patYoY - estPatYoY;
  return diff > 1 ? 'BEAT' : diff < -1 ? 'MISS' : 'INLINE';
}

@Injectable()
export class ResultsService {
  list(status?: string, symbol?: string, now = new Date()): QuarterlyResultDto[] {
    const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
    const out = SEED.map((s): QuarterlyResultDto => {
      const date = new Date(today + s.offsetDays * DAY);
      const declared = !!s.fin && s.offsetDays < 0;
      return {
        id: `${s.symbol.toLowerCase()}-q3fy27`,
        symbol: s.symbol,
        company: s.company,
        quarter: 'Q3 FY27',
        resultDate: date.toISOString().slice(0, 10),
        status: declared ? 'DECLARED' : 'UPCOMING',
        ...(declared && s.fin
          ? {
              revenueCr: s.fin.revenueCr,
              patCr: s.fin.patCr,
              revenueYoYPercent: s.fin.revenueYoY,
              patYoYPercent: s.fin.patYoY,
              verdict: verdictFor(s.fin.patYoY, s.fin.estPatYoY),
            }
          : {}),
        source: 'CURATED_MVP_FEED',
      };
    });
    const st = status?.toUpperCase();
    const sym = symbol?.toUpperCase().trim();
    return out
      .filter((r) => (!st || r.status === st) && (!sym || r.symbol === sym))
      .sort((a, b) => (a.status === b.status ? (a.status === 'UPCOMING' ? a.resultDate.localeCompare(b.resultDate) : b.resultDate.localeCompare(a.resultDate)) : a.status === 'UPCOMING' ? -1 : 1));
  }
}
