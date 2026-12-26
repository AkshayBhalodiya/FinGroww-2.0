import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { Instrument, InstrumentSchema } from '../database/schemas/instrument.schema';
import { Candle, CandleSchema } from '../database/schemas/candle.schema';
import { InstrumentsService } from './instruments.service';
import { InstrumentsController } from './instruments.controller';
import { MarketDataModule } from '../market-data/market-data.module';

@Module({
  imports: [
    MarketDataModule,
    MongooseModule.forFeature([
      { name: Instrument.name, schema: InstrumentSchema },
      { name: Candle.name, schema: CandleSchema },
    ]),
  ],
  controllers: [InstrumentsController],
  providers: [InstrumentsService],
  exports: [InstrumentsService],
})
export class InstrumentsModule {}
