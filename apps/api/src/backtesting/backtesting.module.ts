import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { BacktestJob, BacktestJobSchema } from '../database/schemas/backtest-job.schema';
import { BacktestingController } from './backtesting.controller';
import { BacktestingService } from './backtesting.service';
import { AuthModule } from '../auth/auth.module';

@Module({
  imports: [
    AuthModule,
    MongooseModule.forFeature([{ name: BacktestJob.name, schema: BacktestJobSchema }]),
  ],
  controllers: [BacktestingController],
  providers: [BacktestingService],
})
export class BacktestingModule {}
