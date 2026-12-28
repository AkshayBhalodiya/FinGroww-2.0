import { Module } from '@nestjs/common';
import { MarketOverviewController } from './market-overview.controller';
import { MarketOverviewService } from './market-overview.service';
import { LiveMarketDataAdapter } from './market-data.adapter';
import { MessagingModule } from '../messaging/messaging.module';
import { MarketGateway } from './market.gateway';
import { AlertsModule } from '../alerts/alerts.module';
import { AuthModule } from '../auth/auth.module';

@Module({
  imports: [AlertsModule, AuthModule, MessagingModule],
  controllers: [MarketOverviewController],
  providers: [LiveMarketDataAdapter, MarketOverviewService, MarketGateway],
  exports: [MarketOverviewService, LiveMarketDataAdapter],
})
export class MarketOverviewModule {}
