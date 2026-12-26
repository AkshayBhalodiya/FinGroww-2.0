import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { ScannerDefinition, ScannerDefinitionSchema } from '../database/schemas/scanner-definition.schema';
import { ScannerRun, ScannerRunSchema } from '../database/schemas/scanner-run.schema';
import { ScannersController } from './scanners.controller';
import { ScannersService } from './scanners.service';
import { AuthModule } from '../auth/auth.module';
import { MarketDataModule } from '../market-data/market-data.module';

@Module({
  imports: [
    AuthModule,
    MarketDataModule,
    MongooseModule.forFeature([
      { name: ScannerDefinition.name, schema: ScannerDefinitionSchema },
      { name: ScannerRun.name, schema: ScannerRunSchema },
    ]),
  ],
  controllers: [ScannersController],
  providers: [ScannersService],
})
export class ScannersModule {}
