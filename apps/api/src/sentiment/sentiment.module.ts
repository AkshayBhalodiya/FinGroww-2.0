import { Module } from '@nestjs/common';
import { MarketDataModule } from '../market-data/market-data.module';
import { MarketOverviewModule } from '../market-overview/market-overview.module';
import { OptionsModule } from '../options/options.module';
import { SentimentController } from './sentiment.controller';
import { SentimentService } from './sentiment.service';

@Module({
  imports: [MarketDataModule, MarketOverviewModule, OptionsModule],
  controllers: [SentimentController],
  providers: [SentimentService],
})
export class SentimentModule {}
