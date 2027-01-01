import { Module } from '@nestjs/common';
import { LongTermRecord, LongTermRecordSchema } from '../database/schemas/long-term-record.schema';
import { MongooseModule } from '@nestjs/mongoose';
import { ScannerDefinition, ScannerDefinitionSchema } from '../database/schemas/scanner-definition.schema';
import { ScannerRun, ScannerRunSchema } from '../database/schemas/scanner-run.schema';
import { ScannersController } from './scanners.controller';
import { ScannersService } from './scanners.service';
import { Notification, NotificationSchema } from '../database/schemas/notification.schema';
import { MessagingModule } from '../messaging/messaging.module';
import { ScannerAlertScheduler } from './scanner-alerts';
import { CapBandsService } from './cap-bands';
import { AuthModule } from '../auth/auth.module';
import { MarketDataModule } from '../market-data/market-data.module';

@Module({
  imports: [
    AuthModule,
    MarketDataModule,
    MessagingModule,
    MongooseModule.forFeature([
      { name: ScannerDefinition.name, schema: ScannerDefinitionSchema },
      { name: ScannerRun.name, schema: ScannerRunSchema },
      { name: Notification.name, schema: NotificationSchema },
      { name: LongTermRecord.name, schema: LongTermRecordSchema },
    ]),
  ],
  controllers: [ScannersController],
  providers: [ScannersService, ScannerAlertScheduler, CapBandsService],
})
export class ScannersModule {}
