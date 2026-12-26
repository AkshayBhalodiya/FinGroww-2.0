import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../common/guards/auth.guards';
import { IpoService } from './ipo.service';

@ApiTags('IPO')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('api/v1/ipos')
export class IpoController {
  constructor(private readonly service: IpoService) {}

  @Get()
  @ApiOperation({ summary: 'IPOs: open now, upcoming and recently closed (sample data)' })
  list(@Query('status') status?: string) {
    const all = this.service.list();
    return status ? all.filter((i) => i.status === status.toUpperCase()) : all;
  }

  @Get(':id')
  @ApiOperation({ summary: 'IPO detail' })
  get(@Param('id') id: string) {
    return this.service.get(id);
  }
}
