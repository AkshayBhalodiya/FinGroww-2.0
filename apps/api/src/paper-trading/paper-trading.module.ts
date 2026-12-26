import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { PaperAccount, PaperAccountSchema } from '../database/schemas/paper-account.schema';
import { PaperOrder, PaperOrderSchema } from '../database/schemas/paper-order.schema';
import { PaperLedgerEntry, PaperLedgerEntrySchema } from '../database/schemas/paper-ledger-entry.schema';
import { PaperTradingController } from './paper-trading.controller';
import { PaperTradingService } from './paper-trading.service';
import { AuthModule } from '../auth/auth.module';
import { MarketDataModule } from '../market-data/market-data.module';

@Module({
  imports: [
    AuthModule,
    MarketDataModule,
    MongooseModule.forFeature([
      { name: PaperAccount.name, schema: PaperAccountSchema },
      { name: PaperOrder.name, schema: PaperOrderSchema },
      { name: PaperLedgerEntry.name, schema: PaperLedgerEntrySchema },
    ]),
  ],
  controllers: [PaperTradingController],
  providers: [PaperTradingService],
})
export class PaperTradingModule {}
