import { Controller, Get, Module, Post, UseGuards } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthModule } from '../../auth/auth.module';
import { JwtAuthGuard } from '../../common/guards/auth.guards';
import { Notification, NotificationSchema } from '../../database/schemas/notification.schema';
import { StrategyModule } from '../strategy.module';
import { MessagingModule } from '../../messaging/messaging.module';
import { StrategyLabReport, StrategyLabReportSchema } from '../../database/schemas/strategy-lab-report.schema';
import { MarketDataModule } from '../../market-data/market-data.module';
import { StrategyLabService } from './lab.service';

@ApiTags('Strategy Lab')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('api/v1/strategy-lab')
export class StrategyLabController {
  constructor(private readonly lab: StrategyLabService) {}

  @Get()
  @ApiOperation({ summary: 'Latest backtest of every lab strategy and current signals' })
  report() {
    return this.lab.report();
  }

  @Post('run')
  @ApiOperation({ summary: 'Re-run the backtests in the background' })
  run() {
    return this.lab.start();
  }
}

@Module({
  imports: [
    AuthModule,
    MarketDataModule,
    MessagingModule,
    StrategyModule,
    MongooseModule.forFeature([
      { name: StrategyLabReport.name, schema: StrategyLabReportSchema },
      { name: Notification.name, schema: NotificationSchema },
    ]),
  ],
  controllers: [StrategyLabController],
  providers: [StrategyLabService],
  exports: [StrategyLabService],
})
export class StrategyLabModule {}
