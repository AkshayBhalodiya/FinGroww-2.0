import { Body, Controller, Get, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { IsArray, IsNumber, Min } from 'class-validator';
import { CandleInterval, OptionType, PayoffLegInput } from '@atp/types';
import { OptionalJwtAuthGuard } from '../common/guards/auth.guards';
import { OptionsService } from './options.service';
import { FNO_UNIVERSE } from '../market-overview/fno-universe';

/** Tickers NSE has renamed since the stock universe was written; the chain only answers to the new ones. */
const RENAMED: Record<string, string> = { ZOMATO: 'ETERNAL', TATAMOTORS: 'TMPV' };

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

  @SkipThrottle()
  @Get('underlyings')
  @ApiOperation({ summary: 'Indices and F&O stocks that have an option chain' })
  underlyings() {
    return ['NIFTY', 'BANKNIFTY', 'FINNIFTY', 'MIDCPNIFTY', ...FNO_UNIVERSE.map((s) => RENAMED[s.symbol] ?? s.symbol).sort()];
  }

  @Get('movers')
  @ApiOperation({ summary: 'Biggest NIFTY and BANKNIFTY option premium changes' })
  movers() {
    return this.optionsService.getMovers();
  }

  @Get('future-movers')
  @ApiOperation({ summary: 'Near-month index future gainers and losers, estimated from the index' })
  futureMovers() {
    return this.optionsService.getFutureMovers();
  }

  @SkipThrottle()
  @Get('chart')
  @ApiOperation({ summary: "Today's premium candles for one option contract" })
  chart(@Query('contract') contract = '', @Query('interval') interval?: string) {
    const bars = [CandleInterval.M1, CandleInterval.M3, CandleInterval.M5, CandleInterval.M15].find((i) => i === interval) ?? CandleInterval.M5;
    return this.optionsService.getContractChart(contract, bars);
  }

  @Get('chain')
  @ApiOperation({ summary: 'Read option chain snapshot with OI, IV, PCR and Greeks' })
  getChain(
    @Query('underlying') underlying = 'NIFTY',
    @Query('expiry') expiry?: string,
    @Query('strikeCount') strikeCount?: string,
  ) {
    return this.optionsService.getLiveOrSimulatedChain(underlying, expiry, strikeCount ? Number(strikeCount) : 10);
  }

  @SkipThrottle()
  @Get('contracts')
  @ApiOperation({ summary: 'Search eligible option contracts and expiries for an underlying' })
  getContracts(@Query('underlying') underlying = 'NIFTY', @Query('expiry') expiry?: string) {
    return this.optionsService.getLiveContracts(underlying, expiry);
  }

  @SkipThrottle()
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

  @SkipThrottle()
  @Get('quotes')
  @ApiOperation({ summary: 'Batch read live NSE option contract quotes (comma-separated SYMBOL:STRIKE:TYPE[:EXPIRY])' })
  getOptionQuotesBatch(@Query('items') items = '') {
    const parsed = items
      .split(',')
      .map((raw) => raw.trim())
      .filter(Boolean)
      .map((entry) => {
        const [symbol, strikeStr, optType, expiry] = entry.split(':');
        return {
          symbol: symbol ?? '',
          strike: Number(strikeStr),
          optionType: optType === OptionType.PE ? OptionType.PE : OptionType.CE,
          expiry: expiry || undefined,
        };
      })
      .filter((x) => x.symbol && Number.isFinite(x.strike) && x.strike > 0);
    return this.optionsService.getLiveQuotesBatch(parsed);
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
