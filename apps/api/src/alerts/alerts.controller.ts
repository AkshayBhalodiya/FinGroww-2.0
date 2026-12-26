import { Body, Controller, Delete, Get, Param, Patch, Post, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsEnum, IsIn, IsInt, IsNumber, IsOptional, IsString, Max, Min, ValidateNested } from 'class-validator';
import { AlertConditionType } from '@atp/types';
import { AuthenticatedUser, JwtAuthGuard } from '../common/guards/auth.guards';
import { AlertsService } from './alerts.service';

class CreateAlertDto {
  @IsString() symbol!: string;
  @IsEnum(AlertConditionType) conditionType!: AlertConditionType;
  @IsNumber() @Min(0.05) targetValue!: number;
}

class AdvancedConditionDto {
  @IsIn(['PRICE_ABOVE', 'PRICE_BELOW']) conditionType!: 'PRICE_ABOVE' | 'PRICE_BELOW';
  @IsNumber() @Min(0.05) targetValue!: number;
}

class CreateAdvancedAlertDto {
  @IsString() symbol!: string;
  @IsIn(['AND', 'OR']) logic!: 'AND' | 'OR';
  @IsArray() @ArrayMinSize(2) @ArrayMaxSize(5) @ValidateNested({ each: true }) @Type(() => AdvancedConditionDto)
  conditions!: AdvancedConditionDto[];
  @IsOptional() @IsInt() @Min(0) @Max(1440) cooldownMinutes?: number;
}

class UpdateAlertDto {
  @IsOptional() @IsNumber() @Min(0.05) targetValue?: number;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

@ApiTags('Alerts & Notifications')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('api/v1')
export class AlertsController {
  constructor(private readonly alertsService: AlertsService) {}

  @Get('alerts')
  @ApiOperation({ summary: 'List user alert rules' })
  listAlerts(@Req() req: { user: AuthenticatedUser }) {
    return this.alertsService.listAlerts(req.user.sub);
  }

  @Post('alerts')
  @ApiOperation({ summary: 'Create basic price alert rule' })
  createAlert(@Req() req: { user: AuthenticatedUser }, @Body() dto: CreateAlertDto) {
    return this.alertsService.createAlert(req.user.sub, dto);
  }

  @Get('alerts/advanced')
  @ApiOperation({ summary: 'List multi-condition alert rules' })
  listAdvanced(@Req() req: { user: AuthenticatedUser }) {
    return this.alertsService.listAdvancedAlerts(req.user.sub);
  }

  @Post('alerts/advanced')
  @ApiOperation({ summary: 'Create multi-condition (AND/OR) alert with cooldown' })
  createAdvanced(@Req() req: { user: AuthenticatedUser }, @Body() dto: CreateAdvancedAlertDto) {
    return this.alertsService.createAdvancedAlert(req.user.sub, dto);
  }

  @Patch('alerts/:id')
  @ApiOperation({ summary: 'Edit alert rule' })
  updateAlert(@Req() req: { user: AuthenticatedUser }, @Param('id') id: string, @Body() dto: UpdateAlertDto) {
    return this.alertsService.updateAlert(req.user.sub, id, dto);
  }

  @Delete('alerts/:id')
  @ApiOperation({ summary: 'Delete alert rule' })
  deleteAlert(@Req() req: { user: AuthenticatedUser }, @Param('id') id: string) {
    return this.alertsService.deleteAlert(req.user.sub, id);
  }

  @Get('notifications')
  @ApiOperation({ summary: 'List in-app notifications' })
  listNotifications(@Req() req: { user: AuthenticatedUser }) {
    return this.alertsService.listNotifications(req.user.sub);
  }

  @Patch('notifications/:id/read')
  @ApiOperation({ summary: 'Mark notification as read' })
  markRead(@Req() req: { user: AuthenticatedUser }, @Param('id') id: string) {
    return this.alertsService.markRead(req.user.sub, id);
  }
}
