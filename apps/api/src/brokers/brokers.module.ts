import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { BrokerConnection, BrokerConnectionSchema } from '../database/schemas/broker-connection.schema';
import { BrokersController } from './brokers.controller';
import { BrokersService } from './brokers.service';
import { AuthModule } from '../auth/auth.module';

@Module({
  imports: [
    AuthModule,
    MongooseModule.forFeature([{ name: BrokerConnection.name, schema: BrokerConnectionSchema }]),
  ],
  controllers: [BrokersController],
  providers: [BrokersService],
  exports: [BrokersService],
})
export class BrokersModule {}
