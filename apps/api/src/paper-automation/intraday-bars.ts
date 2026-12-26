import { Injectable } from '@nestjs/common';
import { OhlcvBar } from '../strategy/indicators';

export const INTRADAY_BAR_SOURCE = 'INTRADAY_BAR_SOURCE';

export interface IntradayBarSource {
  /** Closed 15-minute bars that completed at or before `now`, oldest first. Null when unavailable. */
  getClosedBars15m(symbol: string, now: Date): Promise<OhlcvBar[] | null>;
}

/**
 * No licensed or dev intraday feed is wired yet (Phase 2 Task 2B). Returns no bars, so no entry
 * can be made. Ruling recorded in the Phase 4 ledger.
 */
@Injectable()
export class NoIntradayBarSource implements IntradayBarSource {
  async getClosedBars15m(): Promise<OhlcvBar[] | null> {
    return null;
  }
}
