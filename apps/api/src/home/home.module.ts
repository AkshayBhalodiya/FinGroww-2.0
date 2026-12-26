import { Module } from '@nestjs/common';
import { AcademyModule } from '../academy/academy.module';
import { AuthModule } from '../auth/auth.module';
import { IpoModule } from '../ipo/ipo.module';
import { MarketOverviewModule } from '../market-overview/market-overview.module';
import { MutualFundsModule } from '../mutual-funds/mutual-funds.module';
import { PortfolioModule } from '../portfolio/portfolio.module';
import { ResultsModule } from '../results/results.module';
import { HomeController } from './home.controller';
import { HomeService } from './home.service';

@Module({
  imports: [AuthModule, MarketOverviewModule, PortfolioModule, MutualFundsModule, IpoModule, ResultsModule, AcademyModule],
  controllers: [HomeController],
  providers: [HomeService],
})
export class HomeModule {}
