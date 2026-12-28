import { Module } from '@nestjs/common';
import { AlertsModule } from '../alerts/alerts.module';
import { AuthModule } from '../auth/auth.module';
import { MarketOverviewModule } from '../market-overview/market-overview.module';
import { PaperTradingModule } from '../paper-trading/paper-trading.module';
import { SetupsModule } from '../setups/setups.module';
import { BriefingService } from './briefing.service';
import { MessagingController } from './messaging.controller';
import { MessagingModule } from './messaging.module';

@Module({
  imports: [AuthModule, AlertsModule, MarketOverviewModule, PaperTradingModule, SetupsModule, MessagingModule],
  controllers: [MessagingController],
  providers: [BriefingService],
})
export class BriefingModule {}
