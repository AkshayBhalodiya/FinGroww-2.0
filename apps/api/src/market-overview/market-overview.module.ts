import { Module } from '@nestjs/common';
import { MarketOverviewController } from './market-overview.controller';
import { MarketOverviewService } from './market-overview.service';
import { LiveMarketDataAdapter } from './market-data.adapter';
import { MarketGateway } from './market.gateway';
import { AlertsModule } from '../alerts/alerts.module';
import { AuthModule } from '../auth/auth.module';

@Module({
  imports: [AlertsModule, AuthModule],
  controllers: [MarketOverviewController],
  providers: [LiveMarketDataAdapter, MarketOverviewService, MarketGateway],
  exports: [MarketOverviewService, LiveMarketDataAdapter],
})
export class MarketOverviewModule {}
