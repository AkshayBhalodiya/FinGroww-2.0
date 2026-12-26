import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { MarketHoliday, MarketHolidaySchema } from '../database/schemas/market-holiday.schema';
import { PaperAccount, PaperAccountSchema } from '../database/schemas/paper-account.schema';
import { PaperAutomationSettings, PaperAutomationSettingsSchema } from '../database/schemas/paper-automation-settings.schema';
import { PaperSignal, PaperSignalSchema } from '../database/schemas/paper-signal.schema';
import { RiskStateRecord, RiskStateSchema } from '../risk/risk-state.schema';
import { MARKET_DATA_PROVIDER } from '../market-data/market-data.provider';
import { MarketDataModule } from '../market-data/market-data.module';
import { AuthModule } from '../auth/auth.module';
import { PaperSessionGateway } from './paper-session.gateway';
import { PaperTradingModule } from '../paper-trading/paper-trading.module';
import { PaperTradingService } from '../paper-trading/paper-trading.service';
import { RealtimeService } from '../realtime/realtime.service';
import { INTRADAY_BAR_SOURCE, NoIntradayBarSource } from './intraday-bars';
import { MongoPaperAutomationStore } from './paper-automation.mongo-store';
import { PaperAutomationScheduler } from './paper-automation.scheduler';
import { PaperAutomationService } from './paper-automation.service';
import { PAPER_AUTOMATION_STORE } from './paper-automation.tokens';

@Module({
  imports: [
    PaperTradingModule,
    MarketDataModule,
    AuthModule,
    MongooseModule.forFeature([
      { name: PaperSignal.name, schema: PaperSignalSchema },
      { name: PaperAutomationSettings.name, schema: PaperAutomationSettingsSchema },
      { name: MarketHoliday.name, schema: MarketHolidaySchema },
      { name: PaperAccount.name, schema: PaperAccountSchema },
      { name: RiskStateRecord.name, schema: RiskStateSchema },
    ]),
  ],
  providers: [
    { provide: INTRADAY_BAR_SOURCE, useClass: NoIntradayBarSource },
    MongoPaperAutomationStore,
    { provide: PAPER_AUTOMATION_STORE, useExisting: MongoPaperAutomationStore },
    {
      provide: PaperAutomationService,
      useFactory: (
        store: MongoPaperAutomationStore,
        paper: PaperTradingService,
        quotes: { getQuote: (s: string) => Promise<{ price: number; asOf: Date } | null> },
        bars: NoIntradayBarSource,
        realtime: RealtimeService,
      ) => new PaperAutomationService(store, paper, quotes, bars, realtime),
      inject: [PAPER_AUTOMATION_STORE, PaperTradingService, MARKET_DATA_PROVIDER, INTRADAY_BAR_SOURCE, RealtimeService],
    },
    PaperAutomationScheduler,
    PaperSessionGateway,
  ],
  exports: [PaperAutomationService],
})
export class PaperAutomationModule {}
