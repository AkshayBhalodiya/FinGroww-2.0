import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AuthModule } from '../auth/auth.module';
import { MfHolding, MfHoldingSchema } from '../database/schemas/mf-holding.schema';
import { MutualFundsController } from './mutual-funds.controller';
import { MutualFundsService } from './mutual-funds.service';

@Module({
  imports: [AuthModule, MongooseModule.forFeature([{ name: MfHolding.name, schema: MfHoldingSchema }])],
  controllers: [MutualFundsController],
  providers: [MutualFundsService],
  exports: [MutualFundsService],
})
export class MutualFundsModule {}
