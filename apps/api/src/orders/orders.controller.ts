import { Body, Controller, Get, Param, Post, Put, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsEnum, IsInt, IsNumber, IsOptional, IsString, Max, Min, MinLength, ValidateIf, MaxLength } from 'class-validator';
import { SetupDirection } from '@atp/types';
import { AuthenticatedUser, JwtAuthGuard } from '../common/guards/auth.guards';
import { OrdersService } from './orders.service';
import { LiveSafetyService } from './live-safety.service';

class OrderPreviewDto {
  @IsString() connectionId!: string;
  @IsString() symbol!: string;
  @IsEnum(SetupDirection) side!: SetupDirection;
  @IsInt() @Min(1) quantity!: number;
  @IsEnum(['MARKET', 'LIMIT']) orderType!: 'MARKET' | 'LIMIT';
  @IsOptional() @IsNumber() @Min(0.05) price?: number;
}

class LiveSafetyDto {
  @IsOptional() @IsBoolean() killSwitch?: boolean;
  @IsOptional() @IsString() @MaxLength(200) killReason?: string;
  @IsOptional() @IsNumber() @Min(1) @Max(100_000_000) maxOrderValue?: number;
  @IsOptional() @IsInt() @Min(1) @Max(500) maxOrdersPerDay?: number;
  @IsOptional() @IsNumber() @Min(1) @Max(100_000_000) dailyLossLimit?: number;
}

class LiveCheckOrderDto {
  @IsString() symbol!: string;
  @IsEnum(['BUY', 'SELL']) side!: 'BUY' | 'SELL';
  @IsInt() @Min(1) quantity!: number;
  @IsEnum(['MARKET', 'LIMIT', 'STOP']) orderType!: 'MARKET' | 'LIMIT' | 'STOP';
  /** The limit price, or the trigger price of a stop-loss. */
  @ValidateIf((o: LiveCheckOrderDto) => o.orderType !== 'MARKET') @IsNumber() @Min(0.05) price?: number;
}

class SubmitOrderDto extends OrderPreviewDto {
  @IsBoolean() explicitConfirmation!: boolean;
  @IsString() @MinLength(6) idempotencyKey!: string;
}

@ApiTags('Orders (Gated Phase 4)')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('api/v1')
export class OrdersController {
  constructor(
    private readonly ordersService: OrdersService,
    private readonly safety: LiveSafetyService,
  ) {}

  @Get('live/safety')
  @ApiOperation({ summary: 'Live order limits, kill switch and readiness checks' })
  liveStatus(@Req() req: { user: AuthenticatedUser }) {
    return this.safety.status(req.user.sub);
  }

  @Put('live/safety')
  @ApiOperation({ summary: 'Change the live order limits or the kill switch' })
  updateLiveSafety(@Req() req: { user: AuthenticatedUser }, @Body() dto: LiveSafetyDto) {
    return this.safety.update(req.user.sub, { ...dto });
  }

  @Post('live/preview')
  @ApiOperation({ summary: 'Check an order against the live limits (never saves or sends)' })
  livePreview(@Req() req: { user: AuthenticatedUser }, @Body() dto: LiveCheckOrderDto) {
    return this.safety.refusals(req.user.sub, dto, { email: req.user.email });
  }

  @Post('orders/preview')
  @ApiOperation({ summary: 'Validate and preview broker order (never submits)' })
  preview(@Req() req: { user: AuthenticatedUser }, @Body() dto: OrderPreviewDto) {
    return this.ordersService.preview(req.user.sub, dto);
  }

  @Post('orders')
  @ApiOperation({ summary: 'Submit broker order (requires explicit confirmation and BROKER_EXECUTION_ENABLED=true)' })
  submit(@Req() req: { user: AuthenticatedUser }, @Body() dto: SubmitOrderDto) {
    return this.ordersService.submit(req.user.sub, dto, req.user.email);
  }

  @Get('orders/:id')
  @ApiOperation({ summary: 'Read broker order state' })
  getById(@Req() req: { user: AuthenticatedUser }, @Param('id') id: string) {
    return this.ordersService.getById(req.user.sub, id);
  }

  @Post('orders/:id/cancel')
  @ApiOperation({ summary: 'Request order cancellation' })
  cancel(@Req() req: { user: AuthenticatedUser }, @Param('id') id: string) {
    return this.ordersService.cancel(req.user.sub, id);
  }

  @Get('broker-trades')
  @ApiOperation({ summary: 'Read reconciled broker trades' })
  listBrokerTrades(@Req() req: { user: AuthenticatedUser }) {
    return this.ordersService.listBrokerTrades(req.user.sub);
  }
}
