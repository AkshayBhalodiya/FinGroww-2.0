import { Body, Controller, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsEnum, IsInt, IsNumber, IsOptional, IsString, Min, MinLength } from 'class-validator';
import { SetupDirection } from '@atp/types';
import { AuthenticatedUser, JwtAuthGuard } from '../common/guards/auth.guards';
import { OrdersService } from './orders.service';

class OrderPreviewDto {
  @IsString() connectionId!: string;
  @IsString() symbol!: string;
  @IsEnum(SetupDirection) side!: SetupDirection;
  @IsInt() @Min(1) quantity!: number;
  @IsEnum(['MARKET', 'LIMIT']) orderType!: 'MARKET' | 'LIMIT';
  @IsOptional() @IsNumber() @Min(0.05) price?: number;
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
  constructor(private readonly ordersService: OrdersService) {}

  @Post('orders/preview')
  @ApiOperation({ summary: 'Validate and preview broker order (never submits)' })
  preview(@Req() req: { user: AuthenticatedUser }, @Body() dto: OrderPreviewDto) {
    return this.ordersService.preview(req.user.sub, dto);
  }

  @Post('orders')
  @ApiOperation({ summary: 'Submit broker order (requires explicit confirmation and BROKER_EXECUTION_ENABLED=true)' })
  submit(@Req() req: { user: AuthenticatedUser }, @Body() dto: SubmitOrderDto) {
    return this.ordersService.submit(req.user.sub, dto);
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
