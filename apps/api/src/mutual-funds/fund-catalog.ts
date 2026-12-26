import { MutualFundDto } from '@atp/types';

type Raw = Omit<MutualFundDto, 'score' | 'redFlags'>;

/** Sample fund data (CURATED_MVP_FEED). Replace with an AMFI/licensed NAV feed before presenting as live. */
export const FUND_RAW: Raw[] = [
  { schemeCode: 'MM-MULTI-DG', name: 'Mahindra Manulife Multi Cap Fund Growth Direct', amc: 'Mahindra Manulife', category: 'Multi Cap', nav: 38.42, navChangePercent: -0.31, expenseRatio: 0.44, aumCr: 5600, return1y: 14.2, return3y: 22.4, categoryReturn3y: 20.1, managerTenureYears: 4.2 },
  { schemeCode: 'TATA-SC-DG', name: 'Tata Small Cap Fund Growth Direct', amc: 'Tata', category: 'Small Cap', nav: 44.1, navChangePercent: -0.52, expenseRatio: 0.38, aumCr: 9800, return1y: 3.0, return3y: 24.8, categoryReturn3y: 23.5, managerTenureYears: 5.1 },
  { schemeCode: 'TATA-DIG-DG', name: 'Tata Digital India Fund Growth Direct', amc: 'Tata', category: 'Sectoral - Technology', nav: 51.7, navChangePercent: -0.44, expenseRatio: 0.34, aumCr: 11200, return1y: 11.0, return3y: 14.9, categoryReturn3y: 14.0, managerTenureYears: 3.0 },
  { schemeCode: 'PPFAS-FC-DG', name: 'Parag Parikh Flexi Cap Fund Growth Direct', amc: 'PPFAS', category: 'Flexi Cap', nav: 83.9, navChangePercent: -0.12, expenseRatio: 0.63, aumCr: 98000, return1y: 5.8, return3y: 21.7, categoryReturn3y: 19.0, managerTenureYears: 9.0 },
  { schemeCode: 'NIPPON-LC-DG', name: 'Nippon India Large Cap Fund Growth Direct', amc: 'Nippon India', category: 'Large Cap', nav: 98.3, navChangePercent: 0.21, expenseRatio: 0.7, aumCr: 36000, return1y: 7.5, return3y: 17.2, categoryReturn3y: 16.0, managerTenureYears: 6.0 },
  { schemeCode: 'QUANT-ACT-DG', name: 'Quant Active Fund Growth Direct', amc: 'Quant', category: 'Multi Cap', nav: 710.2, navChangePercent: -0.9, expenseRatio: 0.6, aumCr: 9000, return1y: -4.2, return3y: 15.0, categoryReturn3y: 20.1, managerTenureYears: 0.7 },
  { schemeCode: 'NEWCO-SM-RG', name: 'NewCo Opportunities Fund Growth Regular', amc: 'NewCo', category: 'Thematic', nav: 12.3, navChangePercent: 0.4, expenseRatio: 2.2, aumCr: 280, return1y: 2.0, return3y: 9.5, categoryReturn3y: 16.0, managerTenureYears: 1.5 },
];

export function scoreFund(f: Raw): { score: number; redFlags: string[] } {
  const redFlags: string[] = [];
  if (f.expenseRatio > 1.5) redFlags.push(`High expense ratio (${f.expenseRatio}%)`);
  if (f.aumCr < 500) redFlags.push(`Small fund size (Rs ${f.aumCr} Cr)`);
  if (f.categoryReturn3y - f.return3y > 3) redFlags.push(`3y return trails category by ${(f.categoryReturn3y - f.return3y).toFixed(1)}%`);
  if (f.managerTenureYears < 1) redFlags.push('Fund manager changed in the last year');

  let score = 5;
  score += Math.max(-2, Math.min(2.5, (f.return3y - f.categoryReturn3y) * 0.5));
  score += f.expenseRatio < 0.8 ? 1 : f.expenseRatio > 1.5 ? -1.5 : 0;
  score += f.managerTenureYears >= 3 ? 0.8 : f.managerTenureYears < 1 ? -0.8 : 0;
  score += f.aumCr >= 1000 ? 0.7 : f.aumCr < 500 ? -0.7 : 0;
  score -= redFlags.length * 0.3;
  return { score: Math.round(Math.max(1, Math.min(10, score)) * 10) / 10, redFlags };
}

export const FUNDS: MutualFundDto[] = FUND_RAW.map((f) => ({ ...f, ...scoreFund(f) }));
