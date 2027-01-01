import { Body, Controller, Delete, Get, Post, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsString, MaxLength } from 'class-validator';
import { AuthenticatedUser, JwtAuthGuard } from '../common/guards/auth.guards';
import { UpstoxService } from './upstox.service';

class UpstoxCodeDto {
  @IsString() @MaxLength(200) code!: string;
  @IsString() @MaxLength(100) state!: string;
}

@ApiTags('Upstox (market data only)')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('api/v1/upstox')
export class UpstoxController {
  constructor(private readonly upstox: UpstoxService) {}

  @Get('status')
  @ApiOperation({ summary: 'Whether Upstox is set up and logged in' })
  status(@Req() req: { user: AuthenticatedUser }) {
    return this.upstox.status(req.user);
  }

  @Get('holdings')
  @ApiOperation({ summary: 'Holdings and open positions in Upstox (read only)' })
  holdings(@Req() req: { user: AuthenticatedUser }) {
    return this.upstox.holdings(req.user);
  }

  @Post('login-url')
  @ApiOperation({ summary: 'Start an Upstox login' })
  async loginUrl(@Req() req: { user: AuthenticatedUser }) {
    return { url: await this.upstox.authorizeUrl(req.user) };
  }

  @Post('connect')
  @ApiOperation({ summary: 'Finish the login with the code Upstox sent back' })
  connect(@Req() req: { user: AuthenticatedUser }, @Body() dto: UpstoxCodeDto) {
    return this.upstox.connect(req.user, dto.code, dto.state);
  }

  @Delete('connection')
  @ApiOperation({ summary: 'Remove the stored Upstox token' })
  disconnect(@Req() req: { user: AuthenticatedUser }) {
    return this.upstox.disconnect(req.user);
  }
}
