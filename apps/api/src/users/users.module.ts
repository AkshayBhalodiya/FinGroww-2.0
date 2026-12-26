import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { User, UserSchema } from '../database/schemas/user.schema';
import { UserPreference, UserPreferenceSchema } from '../database/schemas/user-preference.schema';
import { Trade, TradeSchema } from '../database/schemas/trade.schema';
import { JournalEntry, JournalEntrySchema } from '../database/schemas/journal-entry.schema';
import { AlertRule, AlertRuleSchema } from '../database/schemas/alert-rule.schema';
import { Watchlist, WatchlistSchema } from '../database/schemas/watchlist.schema';
import { RiskProfile, RiskProfileSchema } from '../database/schemas/risk-profile.schema';
import { Portfolio, PortfolioSchema } from '../database/schemas/portfolio.schema';
import { AuthSession, AuthSessionSchema } from '../database/schemas/auth-session.schema';
import { AuditModule } from '../audit/audit.module';
import { UsersService } from './users.service';
import { UsersController } from './users.controller';
import { AuthModule } from '../auth/auth.module';

@Module({
  imports: [
    AuthModule,
    AuditModule,
    MongooseModule.forFeature([
      { name: User.name, schema: UserSchema },
      { name: UserPreference.name, schema: UserPreferenceSchema },
      { name: Trade.name, schema: TradeSchema },
      { name: JournalEntry.name, schema: JournalEntrySchema },
      { name: AlertRule.name, schema: AlertRuleSchema },
      { name: Watchlist.name, schema: WatchlistSchema },
      { name: RiskProfile.name, schema: RiskProfileSchema },
      { name: Portfolio.name, schema: PortfolioSchema },
      { name: AuthSession.name, schema: AuthSessionSchema },
    ]),
  ],
  controllers: [UsersController],
  providers: [UsersService],
  exports: [UsersService],
})
export class UsersModule {}
