import { Body, Controller, Get, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsArray, IsEnum, IsNumber, IsObject, IsOptional, IsString, Min } from 'class-validator';
import { InstrumentType, SetupDirection, TradeMode, TradeStatus } from '@atp/types';
import { AuthenticatedUser, JwtAuthGuard } from '../common/guards/auth.guards';
import { TradesService } from './trades.service';

class CreateTradeDto {
  @IsString() symbol!: string;
  @IsEnum(InstrumentType) instrumentType!: InstrumentType;
  @IsEnum(SetupDirection) direction!: SetupDirection;
  @IsEnum(TradeMode) mode!: TradeMode;
  @IsNumber() @Min(0.05) plannedEntry!: number;
  @IsNumber() @Min(0.05) stopLoss!: number;
  @IsArray() @IsNumber({}, { each: true }) targets!: number[];
  @IsNumber() @Min(1) quantity!: number;
  @IsOptional() @IsString() notes?: string;
}

class UpdateTradeDto {
  @IsOptional() @IsNumber() @Min(0.05) stopLoss?: number;
  @IsOptional() @IsArray() @IsNumber({}, { each: true }) targets?: number[];
  @IsOptional() @IsString() notes?: string;
}

class TradeEventDto {
  @IsString() eventType!: string;
  @IsObject() payload!: Record<string, unknown>;
}

class CloseTradeDto {
  @IsNumber() @Min(0.05) exitPrice!: number;
  @IsOptional() @IsString() exitReason?: string;
}

@ApiTags('Trades')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('api/v1/trades')
export class TradesController {
  constructor(private readonly tradesService: TradesService) {}

  @Get()
  @ApiOperation({ summary: 'List user trades by optional status' })
  list(@Req() req: { user: AuthenticatedUser }, @Query('status') status?: TradeStatus) {
    return this.tradesService.list(req.user.sub, status);
  }

  @Post()
  @ApiOperation({ summary: 'Create manual or paper tracking trade (never places broker order)' })
  create(@Req() req: { user: AuthenticatedUser }, @Body() dto: CreateTradeDto) {
    return this.tradesService.create(req.user.sub, dto);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Read owned trade' })
  getById(@Req() req: { user: AuthenticatedUser }, @Param('id') id: string) {
    return this.tradesService.getById(req.user.sub, id);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update allowed trade fields' })
  update(@Req() req: { user: AuthenticatedUser }, @Param('id') id: string, @Body() dto: UpdateTradeDto) {
    return this.tradesService.update(req.user.sub, id, dto);
  }

  @Post(':id/events')
  @ApiOperation({ summary: 'Record append-only trade lifecycle event' })
  recordEvent(@Req() req: { user: AuthenticatedUser }, @Param('id') id: string, @Body() dto: TradeEventDto) {
    return this.tradesService.recordEvent(req.user.sub, id, dto.eventType, dto.payload);
  }

  @Post(':id/close')
  @ApiOperation({ summary: 'Close tracking record and compute realized P&L' })
  close(@Req() req: { user: AuthenticatedUser }, @Param('id') id: string, @Body() dto: CloseTradeDto) {
    return this.tradesService.close(req.user.sub, id, dto.exitPrice, dto.exitReason);
  }
}
