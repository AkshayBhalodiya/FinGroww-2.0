import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { Trade, TradeSchema } from '../database/schemas/trade.schema';
import { TradeEvent, TradeEventSchema } from '../database/schemas/trade-event.schema';
import { TradesService } from './trades.service';
import { TradesController } from './trades.controller';
import { AuthModule } from '../auth/auth.module';

@Module({
  imports: [
    AuthModule,
    MongooseModule.forFeature([
      { name: Trade.name, schema: TradeSchema },
      { name: TradeEvent.name, schema: TradeEventSchema },
    ]),
  ],
  controllers: [TradesController],
  providers: [TradesService],
  exports: [TradesService],
})
export class TradesModule {}
