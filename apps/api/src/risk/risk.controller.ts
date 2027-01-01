import { Body, Controller, Get, Post, Put, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsEnum, IsInt, IsNumber, IsOptional, Max, Min } from 'class-validator';
import { InstrumentType, SetupDirection } from '@atp/types';
import { AuthenticatedUser, JwtAuthGuard } from '../common/guards/auth.guards';
import { RiskService } from './risk.service';

class UpdateRiskSettingsDto {
  @IsOptional() @IsNumber() @Min(1000) capital?: number;
  @IsOptional() @IsNumber() @Min(0.1) @Max(20) riskPerTradePercent?: number;
  @IsOptional() @IsNumber() @Min(100) dailyLossLimit?: number;
  @IsOptional() @IsNumber() @Min(100) weeklyLossLimit?: number;
  @IsOptional() @IsInt() @Min(1) @Max(50) maxOpenPositions?: number;
  @IsOptional() @IsBoolean() autoPaused?: boolean;
  @IsOptional() @IsNumber() @Min(0) autoCapital?: number;
  @IsOptional() @IsInt() @Min(0) @Max(100) maxAutoTradesPerDay?: number;
}

class PositionSizeDto {
  @IsNumber() capital!: number;
  @IsNumber() riskPercent!: number;
  @IsNumber() entryPrice!: number;
  @IsNumber() stopPrice!: number;
  @IsEnum(InstrumentType) instrumentType!: InstrumentType;
  @IsOptional() @IsInt() @Min(1) lotSize?: number;
  @IsOptional() @IsNumber() @Min(0) availableCash?: number;
}

class RiskRewardDto {
  @IsNumber() entryPrice!: number;
  @IsNumber() stopPrice!: number;
  @IsNumber() targetPrice!: number;
  @IsEnum(SetupDirection) direction!: SetupDirection;
}

@ApiTags('Risk (CapitalGuard)')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('api/v1/risk')
export class RiskController {
  constructor(private readonly riskService: RiskService) {}

  @Get('settings')
  @ApiOperation({ summary: 'Read CapitalGuard risk preferences' })
  getSettings(@Req() req: { user: AuthenticatedUser }) {
    return this.riskService.getSettings(req.user.sub);
  }

  @Get('profile')
  @ApiOperation({ summary: 'Read CapitalGuard risk profile (alias)' })
  getProfile(@Req() req: { user: AuthenticatedUser }) {
    return this.riskService.getSettings(req.user.sub);
  }

  @Put('settings')
  @ApiOperation({ summary: 'Update daily/per-trade CapitalGuard limits' })
  updateSettings(@Req() req: { user: AuthenticatedUser }, @Body() dto: UpdateRiskSettingsDto) {
    return this.riskService.updateSettings(req.user.sub, dto);
  }

  @Put('profile')
  @ApiOperation({ summary: 'Update CapitalGuard risk profile (alias)' })
  updateProfile(@Req() req: { user: AuthenticatedUser }, @Body() dto: UpdateRiskSettingsDto) {
    return this.riskService.updateSettings(req.user.sub, dto);
  }

  @Get('exposure')
  @ApiOperation({ summary: 'Read current open exposure and position count against CapitalGuard limits' })
  getExposure(@Req() req: { user: AuthenticatedUser }) {
    return this.riskService.getExposure(req.user.sub);
  }

  @Post('position-size')
  @ApiOperation({ summary: 'Deterministic position sizing from capital, risk% and stop' })
  calculatePositionSize(@Body() dto: PositionSizeDto) {
    return this.riskService.calculatePositionSize(dto);
  }

  @Post('reward')
  @ApiOperation({ summary: 'Calculate risk/reward ratio' })
  calculateRiskReward(@Body() dto: RiskRewardDto) {
    return this.riskService.calculateRiskReward(dto);
  }
}
