import { Body, Controller, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsNumber, IsOptional, IsString, Min } from 'class-validator';
import { AuthenticatedUser, JwtAuthGuard } from '../common/guards/auth.guards';
import { BacktestingService } from './backtesting.service';

class RunBacktestDto {
  @IsString() strategyName!: string;
  @IsString() symbol!: string;
  @IsOptional() @IsString() timeframe?: string;
  @IsOptional() @IsNumber() @Min(0) transactionCostPerTrade?: number;
}

@ApiTags('Backtesting')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('api/v1/backtests')
export class BacktestingController {
  constructor(private readonly backtestingService: BacktestingService) {}

  @Post()
  @ApiOperation({ summary: 'Run deterministic strategy backtest with transaction costs' })
  run(@Req() req: { user: AuthenticatedUser }, @Body() dto: RunBacktestDto) {
    return this.backtestingService.runBacktest(req.user.sub, dto);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Read backtest metrics' })
  getOne(@Req() req: { user: AuthenticatedUser }, @Param('id') id: string) {
    return this.backtestingService.getBacktest(req.user.sub, id);
  }

  @Get(':id/trades')
  @ApiOperation({ summary: 'Read simulated backtest trades' })
  getTrades(@Req() req: { user: AuthenticatedUser }, @Param('id') id: string) {
    return this.backtestingService.getTrades(req.user.sub, id);
  }
}
