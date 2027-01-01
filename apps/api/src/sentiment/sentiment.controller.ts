import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { SentimentService } from './sentiment.service';

@ApiTags('Market')
@Controller('api/v1/sentiment')
export class SentimentController {
  constructor(private readonly sentimentService: SentimentService) {}

  @Get()
  @ApiOperation({ summary: 'Five-reading lean of NIFTY and BANKNIFTY, for review only' })
  sentiment() {
    return this.sentimentService.sentiment();
  }
}
