import { Controller, Get, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthenticatedUser, JwtAuthGuard } from '../common/guards/auth.guards';
import { HomeService } from './home.service';

@ApiTags('Home')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('api/v1/home')
export class HomeController {
  constructor(private readonly service: HomeService) {}

  @Get('summary')
  @ApiOperation({ summary: 'Market mood, stocks in buzz and my priorities' })
  summary(@Req() req: { user: AuthenticatedUser }) {
    return this.service.summary(req.user.sub);
  }
}
