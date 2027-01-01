import { Body, Controller, Delete, Get, Patch, Post, Put, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsArray, IsBoolean, IsIn, IsOptional, IsString, MaxLength, IsNumber, Min, Max, Matches } from 'class-validator';
import { AuthenticatedUser, JwtAuthGuard } from '../common/guards/auth.guards';
import { UsersService } from './users.service';

class UpdateMeDto {
  @IsOptional() @IsString() @MaxLength(60) displayName?: string;
  @IsOptional() @Matches(/^$|^\+?[1-9]\d{7,14}$/, { message: 'Enter the phone number as digits, with the country code if you like' }) mobile?: string;
  @IsOptional() @IsString() @MaxLength(60) jobTitle?: string;
  @IsOptional() @IsString() @MaxLength(10) preferredLanguage?: string;
  @IsOptional() @IsString() @MaxLength(50) timezone?: string;
}

class UpdatePreferencesDto {
  @IsOptional() @IsString() tradingStyle?: string;
  @IsOptional() @IsArray() @IsString({ each: true }) preferredInstruments?: string[];
  @IsOptional() @IsArray() @IsString({ each: true }) preferredIndices?: string[];
  @IsOptional() @IsString() experienceLevel?: string;
  @IsOptional() @IsBoolean() notificationsEnabled?: boolean;
  @IsOptional() @IsIn(['NRML', 'MIS']) defaultProduct?: 'NRML' | 'MIS';
  @IsOptional() @IsBoolean() confirmBeforeOrder?: boolean;
  @IsOptional() @IsBoolean() soundEnabled?: boolean;
  @IsOptional() @IsBoolean() afterHoursOrders?: boolean;
  @IsOptional() @IsBoolean() closeOnShortfall?: boolean;
  @IsOptional() @IsIn(['FLAT', 'ITEMISED']) chargesModel?: 'FLAT' | 'ITEMISED' | null;
  @IsOptional() @IsNumber() @Min(10) @Max(100) futureMarginPct?: number | null;
  @IsOptional() @Matches(/^(09:[3-5]\d|1[0-4]:[0-5]\d|15:([01]\d|20))$/, { message: 'intradaySquareOff must be a time from 09:30 to 15:20' }) intradaySquareOff?: string | null;
  @IsOptional() @IsNumber() @Min(1000) @Max(1000000000) maxOrderValue?: number | null;
  @IsOptional() @IsNumber() @Min(0) @Max(500) brokeragePerOrder?: number | null;
  @IsOptional() @IsNumber() @Min(0) @Max(5) slippagePct?: number | null;
  @IsOptional() @IsNumber() @Min(0) @Max(5) optionSlippagePct?: number | null;
  @IsOptional() @IsArray() @IsIn(['TRADES', 'FILLS', 'SIGNALS'], { each: true }) mutedAlerts?: string[];
  @IsOptional() @IsNumber() @Min(0) @Max(100) dpCharge?: number | null;
  @IsOptional() @IsNumber() @Min(1000) @Max(1000000000) startingCash?: number | null;
  @IsOptional() @IsNumber() @Min(0) @Max(500) intradayBrokerage?: number | null;
  @IsOptional() @IsNumber() @Min(0) @Max(5) deliveryBrokeragePct?: number | null;
  @IsOptional() @IsNumber() @Min(0) @Max(0.5) intradayBrokeragePct?: number | null;
  @IsOptional() @IsNumber() @Min(0.01) @Max(100) volumeSharePct?: number | null;
  @IsOptional() @IsString() quietHoursStart?: string;
  @IsOptional() @IsString() quietHoursEnd?: string;
}

class ConsentDto {
  @IsIn(['terms', 'privacy', 'marketData', 'notifications', 'brokerConnection']) key!: string;
  @IsBoolean() granted!: boolean;
}

class DeletionRequestDto {
  @IsString() @MaxLength(72) password!: string;
}

@ApiTags('Users')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('api/v1/users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get('me')
  @ApiOperation({ summary: 'Get current user profile' })
  getMe(@Req() req: { user: AuthenticatedUser }) {
    return this.usersService.getMe(req.user.sub);
  }

  @Patch('me')
  @ApiOperation({ summary: 'Update allowed user profile fields' })
  updateMe(@Req() req: { user: AuthenticatedUser }, @Body() dto: UpdateMeDto) {
    return this.usersService.updateMe(req.user.sub, dto);
  }

  @Get('preferences')
  @ApiOperation({ summary: 'Get user trading and notification preferences' })
  getPreferences(@Req() req: { user: AuthenticatedUser }) {
    return this.usersService.getPreferences(req.user.sub);
  }

  @Patch('preferences')
  @ApiOperation({ summary: 'Update user preferences' })
  updatePreferences(@Req() req: { user: AuthenticatedUser }, @Body() dto: UpdatePreferencesDto) {
    return this.usersService.updatePreferences(req.user.sub, dto);
  }

  @Get('consents')
  @ApiOperation({ summary: 'Read consent ledger (terms, privacy, market data, notifications, broker)' })
  getConsents(@Req() req: { user: AuthenticatedUser }) {
    return this.usersService.getConsents(req.user.sub);
  }

  @Put('consents')
  @ApiOperation({ summary: 'Grant or withdraw one consent; recorded with version and timestamp' })
  setConsent(@Req() req: { user: AuthenticatedUser }, @Body() dto: ConsentDto) {
    return this.usersService.setConsent(req.user.sub, dto.key, dto.granted);
  }

  @Get('me/export')
  @ApiOperation({ summary: 'Download a copy of your own data' })
  exportData(@Req() req: { user: AuthenticatedUser }) {
    return this.usersService.exportData(req.user.sub);
  }

  @Post('me/deletion-request')
  @ApiOperation({ summary: 'Request account deletion (password re-confirmation required)' })
  requestDeletion(@Req() req: { user: AuthenticatedUser }, @Body() dto: DeletionRequestDto) {
    return this.usersService.requestDeletion(req.user.sub, dto.password);
  }

  @Delete('me/deletion-request')
  @ApiOperation({ summary: 'Cancel a pending deletion request' })
  cancelDeletion(@Req() req: { user: AuthenticatedUser }) {
    return this.usersService.cancelDeletion(req.user.sub);
  }
}
