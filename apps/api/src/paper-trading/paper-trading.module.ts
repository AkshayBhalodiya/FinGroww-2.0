import { PaperProposal, PaperProposalSchema } from '../database/schemas/paper-proposal.schema';
import { PaperWaiting, PaperWaitingSchema } from '../database/schemas/paper-waiting.schema';
import { Notification, NotificationSchema } from '../database/schemas/notification.schema';
import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { PaperAccount, PaperAccountSchema } from '../database/schemas/paper-account.schema';
import { PaperOrder, PaperOrderSchema } from '../database/schemas/paper-order.schema';
import { PaperLedgerEntry, PaperLedgerEntrySchema } from '../database/schemas/paper-ledger-entry.schema';
import { Setup, SetupSchema } from '../database/schemas/setup.schema';
import { UserPreference, UserPreferenceSchema } from '../database/schemas/user-preference.schema';
import { StrategyLabModule } from '../strategy/lab/lab.module';
import { MessagingModule } from '../messaging/messaging.module';
import { PaperExitMonitor } from './paper-exit-monitor';
import { PaperTradingController } from './paper-trading.controller';
import { PaperTradingService } from './paper-trading.service';
import { AuthModule } from '../auth/auth.module';
import { MarketDataModule } from '../market-data/market-data.module';
import { RiskModule } from '../risk/risk.module';
import { SetupsModule } from '../setups/setups.module';
import { JournalModule } from '../journal/journal.module';
import { OptionsModule } from '../options/options.module';

@Module({
  imports: [
    AuthModule,
    MarketDataModule,
    RiskModule,
    SetupsModule,
    MessagingModule,
    StrategyLabModule,
    JournalModule,
    OptionsModule,
    MongooseModule.forFeature([
      { name: PaperAccount.name, schema: PaperAccountSchema },
      { name: PaperOrder.name, schema: PaperOrderSchema },
      { name: PaperLedgerEntry.name, schema: PaperLedgerEntrySchema },
      { name: Setup.name, schema: SetupSchema },
      { name: UserPreference.name, schema: UserPreferenceSchema },
      { name: Notification.name, schema: NotificationSchema },
      { name: PaperProposal.name, schema: PaperProposalSchema },
      { name: PaperWaiting.name, schema: PaperWaitingSchema },
    ]),
  ],
  controllers: [PaperTradingController],
  providers: [PaperTradingService, PaperExitMonitor],
  exports: [PaperTradingService],
})
export class PaperTradingModule {}
