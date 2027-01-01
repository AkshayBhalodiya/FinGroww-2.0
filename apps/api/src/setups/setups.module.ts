import { RadarRejection, RadarRejectionSchema } from '../database/schemas/radar-rejection.schema';
import { Module } from '@nestjs/common';
import { DeskRefusal, DeskRefusalSchema } from '../database/schemas/desk-refusal.schema';
import { DeskRefusalsService } from './desk-refusals.service';
import { ZthScan, ZthScanSchema } from '../database/schemas/zth-scan.schema';
import { ScanRun, ScanRunSchema } from '../database/schemas/scan-run.schema';
import { MongooseModule } from '@nestjs/mongoose';
import { Setup, SetupSchema } from '../database/schemas/setup.schema';
import { SetupEvent, SetupEventSchema } from '../database/schemas/setup-event.schema';
import { AppliedSetup, AppliedSetupSchema } from '../database/schemas/applied-setup.schema';
import { UserSetupPreference, UserSetupPreferenceSchema } from '../database/schemas/user-setup-preference.schema';
import { SetupsController } from './setups.controller';
import { SetupsService } from './setups.service';
import { SetupMonitor } from './setup-monitor';
import { Notification, NotificationSchema } from '../database/schemas/notification.schema';
import { MessagingModule } from '../messaging/messaging.module';
import { TradesModule } from '../trades/trades.module';
import { AuthModule } from '../auth/auth.module';
import { MarketDataModule } from '../market-data/market-data.module';
import { StrategyModule } from '../strategy/strategy.module';
import { OptionsModule } from '../options/options.module';
import { RiskModule } from '../risk/risk.module';

@Module({
  imports: [
    AuthModule,
    TradesModule,
    MarketDataModule,
    StrategyModule,
    OptionsModule,
    RiskModule,
    MessagingModule,
    MongooseModule.forFeature([
      { name: Notification.name, schema: NotificationSchema },
      { name: RadarRejection.name, schema: RadarRejectionSchema },
      { name: ZthScan.name, schema: ZthScanSchema },
      { name: DeskRefusal.name, schema: DeskRefusalSchema },
      { name: ScanRun.name, schema: ScanRunSchema },
      { name: Setup.name, schema: SetupSchema },
      { name: SetupEvent.name, schema: SetupEventSchema },
      { name: AppliedSetup.name, schema: AppliedSetupSchema },
      { name: UserSetupPreference.name, schema: UserSetupPreferenceSchema },
    ]),
  ],
  controllers: [SetupsController],
  providers: [SetupsService, SetupMonitor, DeskRefusalsService],
  exports: [SetupsService, DeskRefusalsService],
})
export class SetupsModule {}
