import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../common/guards/auth.guards';
import { NewsService } from './news.service';

@ApiTags('News & Events')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('api/v1')
export class NewsController {
  constructor(private readonly news: NewsService) {}

  @Get('news')
  @ApiOperation({ summary: 'Market news (sample feed) filterable by symbol/category' })
  listNews(@Query('symbol') symbol?: string, @Query('category') category?: string, @Query('limit') limit?: string) {
    return this.news.list({ symbol, category, limit: limit ? Number(limit) : undefined });
  }

  @Get('events')
  @ApiOperation({ summary: 'Economic, earnings, and F&O expiry calendar' })
  listEvents() {
    return this.news.events();
  }
}
