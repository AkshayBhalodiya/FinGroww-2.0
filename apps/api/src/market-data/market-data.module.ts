import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { Candle, CandleSchema } from '../database/schemas/candle.schema';
import { Instrument, InstrumentSchema } from '../database/schemas/instrument.schema';
import { DailyCandlesService } from './daily-candles.service';
import { MARKET_DATA_PROVIDER } from './market-data.provider';
import { YahooDevProvider } from './yahoo-dev.provider';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Candle.name, schema: CandleSchema },
      { name: Instrument.name, schema: InstrumentSchema },
    ]),
  ],
  providers: [
    YahooDevProvider,
    { provide: MARKET_DATA_PROVIDER, useExisting: YahooDevProvider },
    DailyCandlesService,
  ],
  exports: [MARKET_DATA_PROVIDER, DailyCandlesService],
})
export class MarketDataModule {}
