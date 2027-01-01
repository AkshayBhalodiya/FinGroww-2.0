import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { MongooseModule } from '@nestjs/mongoose';
import { ThrottlerModule } from '@nestjs/throttler';
import { ClientIpThrottlerGuard } from './common/guards/client-ip-throttler.guard';
import { BullModule } from '@nestjs/bullmq';
import { APP_GUARD } from '@nestjs/core';
import envConfig from './config/env.config';
import { RealtimeModule } from './realtime/realtime.module';
import { AuditModule } from './audit/audit.module';
import { HealthModule } from './health/health.module';
import { AuthModule } from './auth/auth.module';
import { UsersModule } from './users/users.module';
import { InstrumentsModule } from './instruments/instruments.module';
import { MarketOverviewModule } from './market-overview/market-overview.module';
import { RiskModule } from './risk/risk.module';
import { TradesModule } from './trades/trades.module';
import { SetupsModule } from './setups/setups.module';
import { ActivityModule } from './activity/activity.module';
import { WatchlistsModule } from './watchlists/watchlists.module';
import { AlertsModule } from './alerts/alerts.module';
import { JournalModule } from './journal/journal.module';
import { AdminModule } from './admin/admin.module';
import { AccountDeletionModule } from './account-deletion/account-deletion.module';
import { FeatureFlagsModule } from './feature-flags/feature-flags.module';
import { ScannersModule } from './scanners/scanners.module';
import { OptionsModule } from './options/options.module';
import { SentimentModule } from './sentiment/sentiment.module';
import { AssistantModule } from './assistant/assistant.module';
import { NewsModule } from './news/news.module';
import { PortfolioModule } from './portfolio/portfolio.module';
import { SubscriptionsModule } from './subscriptions/subscriptions.module';
import { PaperTradingModule } from './paper-trading/paper-trading.module';
import { PaperAutomationModule } from './paper-automation/paper-automation.module';
import { SupportModule } from './support/support.module';
import { ReplayModule } from './replay/replay.module';
import { BacktestingModule } from './backtesting/backtesting.module';
import { CoachModule } from './coach/coach.module';
import { BrokersModule } from './brokers/brokers.module';
import { OrdersModule } from './orders/orders.module';
import { DeveloperModule } from './developer/developer.module';
import { StrategyModule } from './strategy/strategy.module';
import { MutualFundsModule } from './mutual-funds/mutual-funds.module';
import { IpoModule } from './ipo/ipo.module';
import { ResultsModule } from './results/results.module';
import { AcademyModule } from './academy/academy.module';
import { BriefingModule } from './messaging/briefing.module';
import { StrategyLabModule } from './strategy/lab/lab.module';
import { HomeModule } from './home/home.module';
import { PushModule } from './push/push.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      load: [envConfig],
      envFilePath: ['../../.env', '.env'],
    }),
    ThrottlerModule.forRoot([
      {
        ttl: 60000,
        limit: 120,
      },
    ]),
    MongooseModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        uri: config.get<string>('mongodbUri'),
        serverSelectionTimeoutMS: 5000,
      }),
    }),
    BullModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        connection: {
          host: config.get<string>('redisHost', 'localhost'),
          port: config.get<number>('redisPort', 6379),
          password: config.get<string>('redisPassword'),
        },
      }),
    }),
    RealtimeModule,
    AuditModule,
    HealthModule,
    AuthModule,
    UsersModule,
    InstrumentsModule,
    MarketOverviewModule,
    RiskModule,
    TradesModule,
    SetupsModule,
    ActivityModule,
    WatchlistsModule,
    AlertsModule,
    JournalModule,
    AdminModule,
    AccountDeletionModule,
    FeatureFlagsModule,
    ScannersModule,
    OptionsModule,
    SentimentModule,
    AssistantModule,
    NewsModule,
    PortfolioModule,
    SubscriptionsModule,
    PaperTradingModule,
    PaperAutomationModule,
    SupportModule,
    ReplayModule,
    BacktestingModule,
    CoachModule,
    BrokersModule,
    OrdersModule,
    DeveloperModule,
    MutualFundsModule,
    IpoModule,
    ResultsModule,
    AcademyModule,
    HomeModule,
    PushModule,
    BriefingModule,
    StrategyLabModule,
    StrategyModule,
  ],
  providers: [
    {
      provide: APP_GUARD,
      useClass: ClientIpThrottlerGuard,
    },
  ],
})
export class AppModule {}
