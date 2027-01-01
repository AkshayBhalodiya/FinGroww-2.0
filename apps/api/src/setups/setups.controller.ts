import { Body, Controller, Get, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsEnum, IsInt, IsString, Min, MinLength } from 'class-validator';
import { SetupCategory, SetupDirection, SetupStatus, TradeMode } from '@atp/types';
import { AuthenticatedUser, JwtAuthGuard, OptionalJwtAuthGuard } from '../common/guards/auth.guards';
import { DeskRefusalsService } from './desk-refusals.service';
import { SetupsService } from './setups.service';

class ApplySetupDto {
  @IsEnum(TradeMode) mode!: TradeMode;
  @IsInt() @Min(1) quantity!: number;
  @IsBoolean() userAcknowledgedRisk!: boolean;
  @IsString() @MinLength(6) idempotencyKey!: string;
}

@ApiTags('Setups & Trade Desk')
@Controller('api/v1')
export class SetupsController {
  constructor(
    private readonly setupsService: SetupsService,
    private readonly deskRefusals: DeskRefusalsService,
  ) {}

  @Get('setups')
  @UseGuards(OptionalJwtAuthGuard)
  @ApiOperation({ summary: 'List active setups filtered by category/direction (hides ones the signed-in user dismissed)' })
  list(
    @Req() req: { user?: AuthenticatedUser },
    @Query('category') category?: SetupCategory,
    @Query('direction') direction?: SetupDirection,
    @Query('status') status?: SetupStatus,
  ) {
    return this.setupsService.list({ category, direction, status }, req.user?.sub);
  }

  @Get('setups/saved')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'List setups saved by the user' })
  listSaved(@Req() req: { user: AuthenticatedUser }) {
    return this.setupsService.listSaved(req.user.sub);
  }

  @Get('setups/history')
  @ApiOperation({ summary: 'Setups that hit their target, failed or expired in the last 7 days' })
  history() {
    return this.setupsService.history();
  }

  @Get('setups/report-card')
  @ApiOperation({ summary: 'Targets and stops per strategy per month for the last six months' })
  reportCard() {
    return this.setupsService.reportCard();
  }

  @Get('setups/performance')
  @UseGuards(OptionalJwtAuthGuard)
  @ApiOperation({ summary: 'Evaluate published setup outcomes and 15m intraday strategy accuracy on real OHLCV bars' })
  getPerformance() {
    return this.setupsService.getPerformanceReport();
  }

  @Get('setups/radar-monitor')
  @UseGuards(OptionalJwtAuthGuard)
  @ApiOperation({ summary: 'Inspect AI-Radar pipeline funnel, gate counts, and recent audit log' })
  getRadarMonitor() {
    return this.setupsService.getRadarMonitor();
  }

  @Get('setups/rejection-backtrack')
  @UseGuards(OptionalJwtAuthGuard)
  @ApiOperation({ summary: 'Replay the setups the scanner refused against the daily bars that followed' })
  getRejectionBacktrack(@Req() req: { user?: AuthenticatedUser }, @Query('days') days?: string) {
    // The scanner's refusals are the same for everyone; a desk's are the signed-in owner's own.
    const userId = req.user?.sub;
    return this.setupsService.rejectionReport(Number(days ?? 30), new Date(), userId ? (since) => this.deskRefusals.rows(userId, since) : undefined);
  }

  @Get('setups/zth/scan')
  @UseGuards(OptionalJwtAuthGuard)
  @ApiOperation({ summary: 'Run AI-ZTH (Zero-to-Hero) NIFTY & BANKNIFTY VWAP/PCR/OI squeeze scan' })
  scanZth() {
    return this.setupsService.scanZth();
  }

  @Get('setups/zth/history')
  @UseGuards(OptionalJwtAuthGuard)
  @ApiOperation({ summary: 'What the index desk saw bar by bar, newest first' })
  zthHistory() {
    return this.setupsService.zthHistory();
  }

  @Get('setups/comeback/scan')
  @UseGuards(OptionalJwtAuthGuard)
  @ApiOperation({ summary: 'Run ComeBack 5D High/Low + 15m ORB + Efficiency telemetry scan' })
  scanComeBack() {
    return this.setupsService.scanComeBack();
  }

  @Post('setups/scan-live')
  @UseGuards(OptionalJwtAuthGuard)
  @ApiOperation({ summary: 'Scan all F&O stocks using EMA/Supertrend/RSI/ATR strategy and publish top BUY & SELL setups' })
  scanLive() {
    return this.setupsService.scanLiveSetups();
  }

  @Get('setups/:id')
  @ApiOperation({ summary: 'Get full setup details, rationale, levels, and validity' })
  getById(@Param('id') id: string) {
    return this.setupsService.getById(id);
  }

  @Get('setups/:id/explanation')
  @ApiOperation({ summary: 'Get the rule-based explanation for a setup' })
  explanation(@Param('id') id: string) {
    return this.setupsService.explanation(id);
  }

  @Post('setups/:id/apply')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Add setup to My Trade Desk (never places a broker order)' })
  applySetup(
    @Req() req: { user: AuthenticatedUser },
    @Param('id') id: string,
    @Body() dto: ApplySetupDto,
  ) {
    return this.setupsService.applySetup(req.user.sub, id, dto);
  }

  @Post('setups/:id/save')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Save setup for user' })
  saveSetup(@Req() req: { user: AuthenticatedUser }, @Param('id') id: string) {
    return this.setupsService.saveSetup(req.user.sub, id);
  }

  @Post('setups/:id/dismiss')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Dismiss setup for user' })
  dismissSetup(@Req() req: { user: AuthenticatedUser }, @Param('id') id: string) {
    return this.setupsService.dismissSetup(req.user.sub, id);
  }

  @Get('my-trade-desk')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'List user applied/tracked setups on My Trade Desk' })
  getMyTradeDesk(@Req() req: { user: AuthenticatedUser }) {
    return this.setupsService.getMyTradeDesk(req.user.sub);
  }
}
