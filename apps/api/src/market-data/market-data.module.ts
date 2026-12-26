import { Module } from '@nestjs/common';
import { MARKET_DATA_PROVIDER } from './market-data.provider';
import { YahooDevProvider } from './yahoo-dev.provider';

@Module({
  providers: [
    YahooDevProvider,
    { provide: MARKET_DATA_PROVIDER, useExisting: YahooDevProvider },
  ],
  exports: [MARKET_DATA_PROVIDER],
})
export class MarketDataModule {}
