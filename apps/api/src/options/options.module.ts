import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { NseOptionChainProvider } from './nse-option-chain.provider';
import { OptionsController } from './options.controller';
import { OptionsService } from './options.service';
import { UpstoxModule } from '../upstox/upstox.module';

@Module({
  imports: [AuthModule, UpstoxModule],
  controllers: [OptionsController],
  providers: [OptionsService, NseOptionChainProvider],
  exports: [OptionsService, NseOptionChainProvider],
})
export class OptionsModule {}
