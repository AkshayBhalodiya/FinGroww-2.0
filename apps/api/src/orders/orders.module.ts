import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { BrokerOrder, BrokerOrderSchema } from '../database/schemas/broker-order.schema';
import { OrdersController } from './orders.controller';
import { OrdersService } from './orders.service';
import { BrokersModule } from '../brokers/brokers.module';
import { AuthModule } from '../auth/auth.module';

@Module({
  imports: [
    AuthModule,
    BrokersModule,
    MongooseModule.forFeature([{ name: BrokerOrder.name, schema: BrokerOrderSchema }]),
  ],
  controllers: [OrdersController],
  providers: [OrdersService],
})
export class OrdersModule {}
