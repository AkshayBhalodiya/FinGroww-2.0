import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../common/guards/auth.guards';
import { ResultsService } from './results.service';

@ApiTags('Results')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('api/v1/results')
export class ResultsController {
  constructor(private readonly service: ResultsService) {}

  @Get()
  @ApiOperation({ summary: 'Quarterly results calendar and declared results (sample data)' })
  list(@Query('status') status?: string, @Query('symbol') symbol?: string) {
    return this.service.list(status, symbol);
  }
}
