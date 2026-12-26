import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { RiskProfile, RiskProfileSchema } from '../database/schemas/risk-profile.schema';
import { Trade, TradeSchema } from '../database/schemas/trade.schema';
import { RiskController } from './risk.controller';
import { RiskService } from './risk.service';
import { AuthModule } from '../auth/auth.module';

@Module({
  imports: [
    AuthModule,
    MongooseModule.forFeature([
      { name: RiskProfile.name, schema: RiskProfileSchema },
      { name: Trade.name, schema: TradeSchema },
    ]),
  ],
  controllers: [RiskController],
  providers: [RiskService],
  exports: [RiskService],
})
export class RiskModule {}
