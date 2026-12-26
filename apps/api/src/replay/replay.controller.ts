import { Body, Controller, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsEnum, IsInt, IsOptional, IsString, Min } from 'class-validator';
import { AuthenticatedUser, JwtAuthGuard } from '../common/guards/auth.guards';
import { ReplayService } from './replay.service';

class CreateReplayDto {
  @IsString() symbol!: string;
  @IsOptional() @IsString() timeframe?: string;
}

class ControlReplayDto {
  @IsEnum(['PLAY', 'PAUSE', 'STEP', 'SEEK']) action!: 'PLAY' | 'PAUSE' | 'STEP' | 'SEEK';
  @IsOptional() @IsInt() @Min(0) seekIndex?: number;
}

@ApiTags('Replay')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('api/v1/replay')
export class ReplayController {
  constructor(private readonly replayService: ReplayService) {}

  @Post('sessions')
  @ApiOperation({ summary: 'Create historical replay session' })
  create(@Req() req: { user: AuthenticatedUser }, @Body() dto: CreateReplayDto) {
    return this.replayService.createSession(req.user.sub, dto.symbol, dto.timeframe);
  }

  @Get('sessions/:id')
  @ApiOperation({ summary: 'Read replay state and current bar' })
  getOne(@Req() req: { user: AuthenticatedUser }, @Param('id') id: string) {
    return this.replayService.getSession(req.user.sub, id);
  }

  @Post('sessions/:id/control')
  @ApiOperation({ summary: 'Play, pause, step, or seek replay cursor' })
  control(@Req() req: { user: AuthenticatedUser }, @Param('id') id: string, @Body() dto: ControlReplayDto) {
    return this.replayService.control(req.user.sub, id, dto.action, dto.seekIndex);
  }
}
