import { Injectable } from '@nestjs/common';
import { MarketIndexItem, MarketOverviewData } from '@atp/types';
import { LiveMarketDataAdapter } from './market-data.adapter';

@Injectable()
export class MarketOverviewService {
  constructor(private readonly adapter: LiveMarketDataAdapter) {}

  async getIndices(): Promise<MarketIndexItem[]> {
    const overview = await this.adapter.fetchLiveOverview();
    return overview.indices;
  }

  getOverview(): Promise<MarketOverviewData> {
    return this.adapter.fetchLiveOverview();
  }
}
