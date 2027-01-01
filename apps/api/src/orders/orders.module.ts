import { BrokerConnection, BrokerConnectionSchema } from '../database/schemas/broker-connection.schema';
import { LiveSafety, LiveSafetySchema } from '../database/schemas/live-safety.schema';
import { MarketDataModule } from '../market-data/market-data.module';
import { LiveSafetyService } from './live-safety.service';
import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { BrokerOrder, BrokerOrderSchema } from '../database/schemas/broker-order.schema';
import { OrdersController } from './orders.controller';
import { OrdersService } from './orders.service';
import { BrokersModule } from '../brokers/brokers.module';
import { AuthModule } from '../auth/auth.module';
import { UpstoxModule } from '../upstox/upstox.module';

@Module({
  imports: [
    AuthModule,
    BrokersModule,
    MarketDataModule,
    UpstoxModule,
    MongooseModule.forFeature([
      { name: BrokerOrder.name, schema: BrokerOrderSchema },
      { name: BrokerConnection.name, schema: BrokerConnectionSchema },
      { name: LiveSafety.name, schema: LiveSafetySchema },
    ]),
  ],
  controllers: [OrdersController],
  providers: [OrdersService, LiveSafetyService],
})
export class OrdersModule {}
