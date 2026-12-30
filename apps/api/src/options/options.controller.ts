import { Body, Controller, Get, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsArray, IsNumber, Min } from 'class-validator';
import { OptionType, PayoffLegInput } from '@atp/types';
import { OptionalJwtAuthGuard } from '../common/guards/auth.guards';
import { OptionsService } from './options.service';

class PayoffDto {
  @IsArray() legs!: PayoffLegInput[];
  @IsNumber() @Min(1) spotCenter!: number;
}

@ApiTags('Options')
@ApiBearerAuth()
@UseGuards(OptionalJwtAuthGuard)
@Controller('api/v1/options')
export class OptionsController {
  constructor(private readonly optionsService: OptionsService) {}

  @Get('chain')
  @ApiOperation({ summary: 'Read option chain snapshot with OI, IV, PCR and Greeks' })
  getChain(@Query('underlying') underlying = 'NIFTY', @Query('expiry') expiry?: string) {
    return this.optionsService.getLiveOrSimulatedChain(underlying, expiry);
  }

  @Get('contracts')
  @ApiOperation({ summary: 'Search eligible option contracts and expiries for an underlying' })
  getContracts(@Query('underlying') underlying = 'NIFTY', @Query('expiry') expiry?: string) {
    return this.optionsService.getLiveContracts(underlying, expiry);
  }

  @Get('quote')
  @ApiOperation({ summary: 'Read live NSE option contract quote (premium, bid/ask, OI, IV, expiry)' })
  getOptionQuote(
    @Query('symbol') symbol: string,
    @Query('strike') strike: string,
    @Query('optionType') optionType: OptionType = OptionType.CE,
    @Query('expiry') expiry?: string,
  ) {
    return this.optionsService.getLiveQuote(symbol, Number(strike), optionType, expiry);
  }

  @Get('greeks')
  @ApiOperation({ summary: 'Calculate Black-Scholes Greeks with source and timestamp' })
  getGreeks(
    @Query('spot') spot: string,
    @Query('strike') strike: string,
    @Query('daysToExpiry') daysToExpiry: string,
    @Query('ivPercent') ivPercent: string,
    @Query('optionType') optionType: OptionType = OptionType.CE,
  ) {
    return this.optionsService.calculateGreeks({
      spot: Number(spot),
      strike: Number(strike),
      daysToExpiry: Number(daysToExpiry),
      ivPercent: Number(ivPercent),
      optionType,
    });
  }

  @Post('payoff')
  @ApiOperation({ summary: 'Calculate multi-leg strategy payoff and breakevens' })
  calculatePayoff(@Body() dto: PayoffDto) {
    return this.optionsService.calculatePayoff(dto.legs, dto.spotCenter);
  }

  @Post('margin-estimate')
  @ApiOperation({ summary: 'Indicative margin estimate for option strategy' })
  estimateMargin(@Body() dto: PayoffDto) {
    const payoff = this.optionsService.calculatePayoff(dto.legs, dto.spotCenter);
    const unlimited = payoff.maxLoss === 'UNLIMITED';
    const worstLoss = typeof payoff.maxLoss === 'number' ? Math.abs(payoff.maxLoss) : 0;
    return {
      indicativeMargin: unlimited ? null : worstLoss,
      unlimitedRisk: unlimited,
      warnings: payoff.warnings ?? [],
      note: unlimited
        ? 'Margin cannot be bounded for undefined-risk strategies; the exchange SPAN/exposure margin from your broker applies.'
        : 'Indicative estimate only; verify final margin with your broker.',
    };
  }
}
