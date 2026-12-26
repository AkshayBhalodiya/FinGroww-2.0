import { Body, Controller, Delete, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsArray, IsBoolean, IsString } from 'class-validator';
import { AuthenticatedUser, JwtAuthGuard } from '../common/guards/auth.guards';
import { BrokersService } from './brokers.service';

class ConnectBrokerDto {
  @IsBoolean() consentAccepted!: boolean;
  @IsArray() @IsString({ each: true }) scopes!: string[];
}

@ApiTags('Brokers (Gated Phase 4)')
@Controller('api/v1/brokers')
export class BrokersController {
  constructor(private readonly brokersService: BrokersService) {}

  @Get()
  @ApiOperation({ summary: 'List supported brokers and capabilities' })
  listSupported() {
    return this.brokersService.listSupported();
  }

  @Post(':broker/connect')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Start broker authorization with explicit consent' })
  connect(
    @Req() req: { user: AuthenticatedUser },
    @Param('broker') broker: string,
    @Body() dto: ConnectBrokerDto,
  ) {
    return this.brokersService.connect(req.user.sub, broker, dto.consentAccepted, dto.scopes);
  }

  @Get('connections')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'List user broker connections' })
  listConnections(@Req() req: { user: AuthenticatedUser }) {
    return this.brokersService.listConnections(req.user.sub);
  }

  @Delete('connections/:id')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Disconnect and revoke broker connection' })
  disconnect(@Req() req: { user: AuthenticatedUser }, @Param('id') id: string) {
    return this.brokersService.disconnect(req.user.sub, id);
  }

  @Post('connections/:id/sync')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Sync holdings and positions from broker' })
  sync(@Req() req: { user: AuthenticatedUser }, @Param('id') id: string) {
    return this.brokersService.sync(req.user.sub, id);
  }

  @Get('connections/:id/holdings')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Read synced broker holdings' })
  async getHoldings(@Req() req: { user: AuthenticatedUser }, @Param('id') id: string) {
    await this.brokersService.getOwnedConnection(req.user.sub, id);
    return [];
  }

  @Get('connections/:id/positions')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Read synced broker positions' })
  async getPositions(@Req() req: { user: AuthenticatedUser }, @Param('id') id: string) {
    await this.brokersService.getOwnedConnection(req.user.sub, id);
    return [];
  }
}
