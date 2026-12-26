import { Body, Controller, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsNumber, IsOptional, IsString, MaxLength, Min, MinLength } from 'class-validator';
import { AuthenticatedUser, JwtAuthGuard } from '../common/guards/auth.guards';
import { PortfolioService } from './portfolio.service';

class CreatePortfolioDto {
  @IsString() @MinLength(1) @MaxLength(60) name!: string;
}

class AddHoldingDto {
  @IsString() symbol!: string;
  @IsString() sector!: string;
  @IsNumber() @Min(1) quantity!: number;
  @IsNumber() @Min(0.05) averageCost!: number;
  @IsNumber() @Min(0.05) currentPrice!: number;
}

class StressTestDto {
  @IsOptional() @IsNumber() marketShockPercent?: number;
  @IsOptional() @IsString() scenarioCode?: string;
}

@ApiTags('Portfolios')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('api/v1/portfolios')
export class PortfolioController {
  constructor(private readonly portfolioService: PortfolioService) {}

  @Get()
  @ApiOperation({ summary: 'List user portfolios' })
  list(@Req() req: { user: AuthenticatedUser }) {
    return this.portfolioService.list(req.user.sub);
  }

  @Post()
  @ApiOperation({ summary: 'Create portfolio' })
  create(@Req() req: { user: AuthenticatedUser }, @Body() dto: CreatePortfolioDto) {
    return this.portfolioService.create(req.user.sub, dto.name);
  }

  @Get(':id/holdings')
  @ApiOperation({ summary: 'Read portfolio holdings' })
  getHoldings(@Req() req: { user: AuthenticatedUser }, @Param('id') id: string) {
    return this.portfolioService.getHoldings(req.user.sub, id);
  }

  @Post(':id/holdings')
  @ApiOperation({ summary: 'Add holding to portfolio' })
  addHolding(@Req() req: { user: AuthenticatedUser }, @Param('id') id: string, @Body() dto: AddHoldingDto) {
    return this.portfolioService.addHolding(req.user.sub, id, dto);
  }

  @Post(':id/refresh')
  @ApiOperation({ summary: 'Re-price holdings from the market-data provider' })
  refresh(@Req() req: { user: AuthenticatedUser }, @Param('id') id: string) {
    return this.portfolioService.refreshPrices(req.user.sub, id);
  }

  @Get(':id/health')
  @ApiOperation({ summary: 'Concentration and diversification indicators' })
  getHealth(@Req() req: { user: AuthenticatedUser }, @Param('id') id: string) {
    return this.portfolioService.getHealth(req.user.sub, id);
  }

  @Get(':id/stress-scenarios')
  @ApiOperation({ summary: 'List predefined stress scenarios' })
  listScenarios(@Req() req: { user: AuthenticatedUser }, @Param('id') id: string) {
    return this.portfolioService.getHoldings(req.user.sub, id).then(() => this.portfolioService.listStressScenarios());
  }

  @Post(':id/stress-test')
  @ApiOperation({ summary: 'Run scenario stress test on portfolio' })
  stressTest(@Req() req: { user: AuthenticatedUser }, @Param('id') id: string, @Body() dto: StressTestDto) {
    return this.portfolioService.stressTest(req.user.sub, id, dto.marketShockPercent, dto.scenarioCode);
  }
}
