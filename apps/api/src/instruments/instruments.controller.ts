import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { InstrumentsService } from './instruments.service';

@ApiTags('Instruments')
@Controller('api/v1/instruments')
export class InstrumentsController {
  constructor(private readonly instrumentsService: InstrumentsService) {}

  @Get('search')
  @ApiOperation({ summary: 'Search canonical instrument master' })
  @ApiQuery({ name: 'q', required: false })
  search(@Query('q') q = '') {
    return this.instrumentsService.search(q);
  }

  @Get('quote')
  @ApiOperation({ summary: 'Fetch latest quote for a symbol from NSE/Yahoo development providers' })
  @ApiQuery({ name: 'symbol', required: true, example: 'RELIANCE' })
  getQuote(@Query('symbol') symbol: string) {
    return this.instrumentsService.getQuote(symbol);
  }

  @Get(':id/levels')
  @ApiOperation({ summary: 'Daily pivot levels from stored daily bars (HISTORICAL)' })
  getLevels(@Param('id') id: string) {
    return this.instrumentsService.getLevels(id);
  }

  @Get(':id/candles')
  @ApiOperation({ summary: 'Get bounded OHLC candles with source and simulated freshness metadata' })
  @ApiQuery({ name: 'interval', required: false, example: '15m' })
  @ApiQuery({ name: 'from', required: false, description: 'ISO timestamp; must be supplied with to' })
  @ApiQuery({ name: 'to', required: false, description: 'ISO timestamp; must be supplied with from' })
  @ApiQuery({ name: 'forming', required: false, description: 'true adds the bar still in progress' })
  getCandles(
    @Param('id') id: string,
    @Query('interval') interval?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('forming') forming?: string,
  ) {
    return this.instrumentsService.getCandles(id, interval, from, to, forming === 'true');
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get one canonical instrument' })
  getById(@Param('id') id: string) {
    return this.instrumentsService.getById(id);
  }
}
