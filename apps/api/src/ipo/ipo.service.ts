import { Injectable, NotFoundException } from '@nestjs/common';
import { IpoDto } from '@atp/types';

const DAY = 86400000;
const iso = (d: Date) => d.toISOString().slice(0, 10);

/** Dates are offsets from "today" so sample statuses stay meaningful. Replace with an exchange/registrar feed. */
const SEED: Array<Omit<IpoDto, 'status' | 'openDate' | 'closeDate' | 'listingDate' | 'minInvestment' | 'source'> & { openOffset: number; days: number }> = [
  { id: 'sagar-defence', company: 'Sagar Defence Engineering', symbol: 'SAGARDEF', segment: 'MAINBOARD', priceBandLow: 85, priceBandHigh: 90, lotSize: 166, issueSizeCr: 410, subscriptionTimes: 3.4, openOffset: -1, days: 3 },
  { id: 'krishna-buildspace', company: 'Krishna Buildspace', symbol: 'KRISHNABS', segment: 'SME', priceBandLow: 120, priceBandHigh: 126, lotSize: 1000, issueSizeCr: 62, subscriptionTimes: 1.8, openOffset: -1, days: 3 },
  { id: 'greenvolt', company: 'GreenVolt Energy', symbol: 'GREENVOLT', segment: 'MAINBOARD', priceBandLow: 300, priceBandHigh: 315, lotSize: 47, issueSizeCr: 1200, openOffset: 4, days: 3 },
  { id: 'medilab', company: 'MediLab Diagnostics', symbol: 'MEDILAB', segment: 'MAINBOARD', priceBandLow: 210, priceBandHigh: 220, lotSize: 68, issueSizeCr: 760, subscriptionTimes: 12.6, openOffset: -10, days: 3 },
];

@Injectable()
export class IpoService {
  list(now = new Date()): IpoDto[] {
    const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    return SEED.map(({ openOffset, days, ...s }) => {
      const open = new Date(today.getTime() + openOffset * DAY);
      const close = new Date(open.getTime() + (days - 1) * DAY);
      const listing = new Date(close.getTime() + 4 * DAY);
      const status: IpoDto['status'] = today < open ? 'UPCOMING' : today <= close ? 'OPEN' : 'CLOSED';
      return {
        ...s,
        status,
        openDate: iso(open),
        closeDate: iso(close),
        listingDate: iso(listing),
        minInvestment: s.lotSize * s.priceBandHigh,
        subscriptionTimes: status === 'UPCOMING' ? undefined : s.subscriptionTimes,
        source: 'CURATED_MVP_FEED',
      };
    }).sort((a, b) => ({ OPEN: 0, UPCOMING: 1, CLOSED: 2 })[a.status] - ({ OPEN: 0, UPCOMING: 1, CLOSED: 2 })[b.status]);
  }

  get(id: string): IpoDto {
    const found = this.list().find((i) => i.id === id);
    if (!found) throw new NotFoundException({ code: 'IPO_NOT_FOUND', message: 'IPO not found' });
    return found;
  }
}
