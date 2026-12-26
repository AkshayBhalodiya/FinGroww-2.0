import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { MarketOverviewService } from './market-overview.service';

@ApiTags('Market')
@Controller('api/v1/market')
export class MarketOverviewController {
  constructor(private readonly marketOverviewService: MarketOverviewService) {}

  @Get('overview')
  @ApiOperation({ summary: 'Get market overview, breadth, gainers, losers and data freshness' })
  getOverview() {
    return this.marketOverviewService.getOverview();
  }

  @Get('indices')
  @ApiOperation({ summary: 'Get supported index values and timestamps' })
  getIndices() {
    return this.marketOverviewService.getIndices();
  }
}
