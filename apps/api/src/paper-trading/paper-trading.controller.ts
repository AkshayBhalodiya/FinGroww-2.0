import { Body, Controller, Delete, Get, Param, Patch, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ValidateNested, IsArray, IsBoolean, IsEnum, IsIn, IsInt, IsNumber, IsOptional, IsString, Max, Min, MinLength, MaxLength, Matches } from 'class-validator';
import { SetupDirection } from '@atp/types';
import { AuthenticatedUser, JwtAuthGuard } from '../common/guards/auth.guards';
import { PaperTradingService } from './paper-trading.service';

class CreatePaperAccountDto {
  @IsString() name!: string;
  @IsOptional() @IsNumber() @Min(1000) initialBalance?: number;
}

class RenameAccountDto {
  @IsString() @MaxLength(60) name!: string;
}

class AddFundsDto {
  @IsNumber()
  @Min(1000)
  @Max(100_000_000)
  amount!: number;
}

class BookAtDto {
  @IsNumber() @Min(0.05) price!: number;
  /** 0 sells nothing there and only moves the stop. */
  @IsNumber() @Min(0) @Max(100) pct!: number;
}

class SubmitPaperOrderDto {
  @IsString() accountId!: string;
  @IsString() symbol!: string;
  @IsEnum(SetupDirection) side!: SetupDirection;
  @IsEnum(['MARKET', 'LIMIT']) orderType!: 'MARKET' | 'LIMIT';
  @IsInt() @Min(1) quantity!: number;
  @IsNumber() @Min(0.05) requestedPrice!: number;
  @IsString() @MinLength(6) clientOrderId!: string;
  @IsOptional() @IsNumber() @Min(0.05) triggerPrice?: number;
  @IsOptional() @IsNumber() @Min(0.05) stopLoss?: number;
  @IsOptional() @IsNumber() @Min(0.05) targetPrice?: number;
  @IsOptional() @IsBoolean() trailingSl?: boolean;
  @IsOptional() @IsEnum(['NRML', 'MIS']) product?: 'NRML' | 'MIS';
  @IsOptional() @IsArray() @ArrayMaxSize(3) @ValidateNested({ each: true }) @Type(() => BookAtDto) bookAt?: BookAtDto[];
  @IsOptional() @IsEnum(['TARGETS', 'COST', 'NONE']) trailRule?: 'TARGETS' | 'COST' | 'NONE';
  @IsOptional() @IsNumber() @Min(0.5) @Max(50) trailPct?: number;
}

class EstimateOrderDto {
  @IsString() symbol!: string;
  @Type(() => Number) @IsInt() @Min(1) quantity!: number;
  @Type(() => Number) @IsNumber() @Min(0.05) price!: number;
  @IsOptional() @IsEnum(['NRML', 'MIS']) product?: 'NRML' | 'MIS';
}

class AmendPaperOrderDto {
  @IsInt() @Min(1) quantity!: number;
  @IsNumber() @Min(0.05) requestedPrice!: number;
  @IsOptional() @IsNumber() @Min(0.05) stopLoss?: number;
  @IsOptional() @IsNumber() @Min(0.05) targetPrice?: number;
}

class ClosePaperPositionDto {
  @IsString() accountId!: string;
  @IsString() @MinLength(6) idempotencyKey!: string;
  @IsOptional() @IsString() exitReason?: string;
  /** Leave out to close the whole position. */
  @IsOptional() @IsInt() @Min(1) quantity?: number;
}

class PositionLevelsDto {
  @IsString() accountId!: string;
  @IsOptional() @IsNumber() @Min(0.05) stopLoss?: number | null;
  @IsOptional() @IsNumber() @Min(0.05) targetPrice?: number | null;
}

class AutoTradeSettingDto {
  @IsOptional() @IsBoolean() enabled?: boolean;
  @IsOptional() @IsBoolean() approval?: boolean;
  @IsOptional() @IsIn(['OFF', 'RANGE', 'FIXED']) priceWait?: 'OFF' | 'RANGE' | 'FIXED';
  @IsOptional() @IsNumber() @Min(0.1) @Max(5) priceWaitBand?: number;
}

class IndexDeskDto {
  @IsOptional() @IsIn(['MANUAL', 'ASK', 'AUTO']) mode?: 'MANUAL' | 'ASK' | 'AUTO';
  @IsOptional() @IsNumber() @Min(1000) @Max(10_000_000) amountPerTrade?: number;
  @IsOptional() @IsNumber() @Min(0) capitalCap?: number;
  @IsOptional() @IsInt() @Min(1) @Max(20) maxTradesPerDay?: number;
  @IsOptional() @IsNumber() @Min(5) @Max(90) stopPct?: number;
  @IsOptional() @IsNumber() @Min(5) @Max(500) targetPct?: number;
  @IsOptional() @IsNumber() @Min(0) @Max(90) trapStopPct?: number;
  @IsOptional() @IsNumber() @Min(0) @Max(50) t1SellPct?: number;
  @IsOptional() @IsNumber() @Min(0) @Max(50) t2SellPct?: number;
  @IsOptional() @IsArray() @IsIn(['NIFTY', 'BANKNIFTY'], { each: true }) indices?: string[];
  @IsOptional() @IsNumber() @Min(0) lossStop?: number;
  @IsOptional() @IsArray() @IsIn(['SQUEEZE', 'TRAP', 'GAMMA'], { each: true }) modules?: string[];
  @IsOptional() @IsInt() @Min(0) @Max(100) expiryDayMaxLots?: number;
  @IsOptional() @IsBoolean() expiryDayTrades?: boolean;
  @IsOptional() @IsNumber() @Min(0) capitalFloor?: number;
}

/** 09:30 to 15:15 IST. */
const DESK_TIME = /^(09:[3-5]\d|1[0-4]:[0-5]\d|15:(0\d|1[0-5]))$/;

class ComeBackDeskDto {
  @IsOptional() @IsIn(['MANUAL', 'ASK', 'AUTO']) mode?: 'MANUAL' | 'ASK' | 'AUTO';
  @IsOptional() @IsNumber() @Min(1000) @Max(10_000_000) budget?: number;
  @IsOptional() @IsNumber() @Min(0) capitalCap?: number;
  @IsOptional() @IsInt() @Min(1) @Max(12) maxSignalsPerDay?: number;
  @IsOptional() @IsNumber() @Min(0) dailyLossLimit?: number;
  @IsOptional() @IsBoolean() moveToCost?: boolean;
  @IsOptional() @IsArray() @IsIn(['orb', 'range'], { each: true }) strategies?: string[];
  @IsOptional() @IsIn(['TIERED', 'DAY', 'FIVE_DAY']) confirmation?: 'TIERED' | 'DAY' | 'FIVE_DAY';
  @IsOptional() @IsNumber() @Min(5) @Max(50) stopPct?: number;
  @IsOptional() @IsNumber() @Min(0.5) @Max(10) targetR?: number;
  @IsOptional() @IsBoolean() expiryDayTrades?: boolean;
  @IsOptional() @Matches(DESK_TIME) entryCutoff?: string;
  @IsOptional() @Matches(DESK_TIME) squareOff?: string;
  @IsOptional() @IsInt() @Min(0) @Max(240) reentryMinutes?: number;
  @IsOptional() @IsInt() @Min(0) @Max(240) flipMinutes?: number;
  @IsOptional() @IsInt() @Min(0) @Max(30) maxOpenLegs?: number;
  @IsOptional() @IsArray() @IsIn(['NIFTY', 'BANKNIFTY'], { each: true }) indices?: string[];
}

class ProposalDecisionDto {
  @IsBoolean() approve!: boolean;
}

class SetInstrumentsDto {
  @IsArray() @IsIn(['STOCKS', 'INDEX_OPTIONS', 'INDEX_FUTURES'], { each: true })
  instruments!: Array<'STOCKS' | 'INDEX_OPTIONS' | 'INDEX_FUTURES'>;
  @IsOptional() @IsIn(['BALANCE', 'RISK']) sizing?: 'BALANCE' | 'RISK';
}

@ApiTags('Paper Trading')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('api/v1/paper')
export class PaperTradingController {
  constructor(private readonly paperService: PaperTradingService) {}

  @Get('market-status')
  @ApiOperation({ summary: 'Check whether NSE market hours are open for paper trading (Mon-Fri 09:15-15:30 IST, excluding holidays)' })
  getMarketStatus() {
    return this.paperService.getMarketStatus();
  }

  @Get('contracts')
  @ApiOperation({ summary: 'Expiries, lot size and ATM strike for index paper contracts' })
  listContracts(@Query('underlying') underlying = 'NIFTY') {
    return this.paperService.listContracts(underlying);
  }

  @Get('quote')
  @ApiOperation({ summary: 'Paper price for a symbol; options and futures are model estimates' })
  getQuote(@Query('symbol') symbol = '') {
    return this.paperService.getPaperQuote(symbol);
  }

  @Patch('accounts/:id/instruments')
  @ApiOperation({ summary: 'Choose what auto-trade may buy on this account' })
  setInstruments(@Req() req: { user: AuthenticatedUser }, @Param('id') id: string, @Body() dto: SetInstrumentsDto) {
    return this.paperService.setAutoInstruments(req.user.sub, id, dto.instruments, dto.sizing);
  }

  @Get('estimate')
  @ApiOperation({ summary: 'Charges and cash a simulated order would take' })
  estimateOrder(@Req() req: { user: AuthenticatedUser }, @Query() query: EstimateOrderDto) {
    return this.paperService.estimateOrder(req.user.sub, query);
  }

  @Post('accounts')
  @ApiOperation({ summary: 'Create virtual paper trading account (SIMULATED)' })
  createAccount(@Req() req: { user: AuthenticatedUser }, @Body() dto: CreatePaperAccountDto) {
    return this.paperService.createAccount(req.user.sub, dto.name, dto.initialBalance);
  }

  @Get('accounts')
  @ApiOperation({ summary: "List the authenticated user's virtual paper accounts" })
  listAccounts(@Req() req: { user: AuthenticatedUser }) {
    return this.paperService.listAccounts(req.user.sub);
  }

  @Get('accounts/:id')
  @ApiOperation({ summary: 'Read virtual balance and charges' })
  getAccount(@Req() req: { user: AuthenticatedUser }, @Param('id') id: string) {
    return this.paperService.getAccount(req.user.sub, id);
  }

  @Patch('accounts/:id')
  @ApiOperation({ summary: 'Rename a paper account' })
  renameAccount(@Req() req: { user: AuthenticatedUser }, @Param('id') id: string, @Body() dto: RenameAccountDto) {
    return this.paperService.renameAccount(req.user.sub, id, dto.name);
  }

  @Post('accounts/:id/funds')
  @ApiOperation({ summary: 'Add virtual cash to a paper account' })
  addFunds(@Req() req: { user: AuthenticatedUser }, @Param('id') id: string, @Body() dto: AddFundsDto) {
    return this.paperService.addFunds(req.user.sub, id, dto.amount);
  }

  @Delete('accounts/:id')
  @ApiOperation({ summary: 'Remove an empty simulated portfolio' })
  deleteAccount(@Req() req: { user: AuthenticatedUser }, @Param('id') id: string) {
    return this.paperService.deleteAccount(req.user.sub, id);
  }

  @Get('accounts/:id/reconcile')
  @ApiOperation({ summary: 'Check that virtual cash equals initial balance plus every ledger entry' })
  reconcile(@Req() req: { user: AuthenticatedUser }, @Param('id') id: string) {
    return this.paperService.reconcile(req.user.sub, id);
  }

  @Get('accounts/:id/performance')
  @ApiOperation({ summary: 'Win rate, net P&L and drawdown of closed simulated trades' })
  getPerformance(@Req() req: { user: AuthenticatedUser }, @Param('id') id: string) {
    return this.paperService.getPerformance(req.user.sub, id);
  }

  @Get('orders')
  @ApiOperation({ summary: 'List simulated orders' })
  listOrders(@Req() req: { user: AuthenticatedUser }, @Query('accountId') accountId?: string) {
    return this.paperService.listOrders(req.user.sub, accountId);
  }

  @Post('orders')
  @ApiOperation({ summary: 'Submit simulated paper order with slippage and charges' })
  submitOrder(@Req() req: { user: AuthenticatedUser }, @Body() dto: SubmitPaperOrderDto) {
    return this.paperService.submitOrder(req.user.sub, dto, { manual: true });
  }

  @Patch('orders/:id')
  @ApiOperation({ summary: 'Change the price, quantity and levels of a waiting simulated buy' })
  amendOrder(@Req() req: { user: AuthenticatedUser }, @Param('id') id: string, @Body() dto: AmendPaperOrderDto) {
    return this.paperService.amendOrder(req.user.sub, id, dto);
  }

  @Post('orders/:id/fill')
  @ApiOperation({ summary: 'Buy a waiting simulated order now at the market price' })
  fillOrderNow(@Req() req: { user: AuthenticatedUser }, @Param('id') id: string) {
    return this.paperService.fillOrderNow(req.user.sub, id);
  }

  @Post('orders/:id/cancel')
  @ApiOperation({ summary: 'Cancel eligible simulated order' })
  cancelOrder(@Req() req: { user: AuthenticatedUser }, @Param('id') id: string) {
    return this.paperService.cancelOrder(req.user.sub, id);
  }

  @Delete('orders/:id')
  @ApiOperation({ summary: 'Cancel open simulated order (completed orders cannot be cancelled)' })
  deleteOrder(@Req() req: { user: AuthenticatedUser }, @Param('id') id: string) {
    return this.paperService.cancelOrder(req.user.sub, id);
  }

  /** Sent with @Res so the global envelope interceptor does not wrap the CSV text in JSON. */
  @Get('export/trades.csv')
  @ApiOperation({ summary: 'Export filled simulated trades of one owned account as CSV' })
  exportTrades(@Req() req: { user: AuthenticatedUser }, @Query('accountId') accountId: string, @Res() res: Response) {
    return this.paperService.exportTradesCsv(req.user.sub, accountId).then((csv) => {
      res.type('text/csv; charset=utf-8').attachment('paper-trades.csv').send(csv);
    });
  }

  @Post('positions/:symbol/close')
  @ApiOperation({ summary: 'Close an open simulated long at market (paper only)' })
  closePosition(@Req() req: { user: AuthenticatedUser }, @Param('symbol') symbol: string, @Body() dto: ClosePaperPositionDto) {
    return this.paperService.closePosition(req.user.sub, dto.accountId, symbol, dto.idempotencyKey, dto.exitReason, dto.quantity, { manual: true });
  }

  @Patch('positions/:symbol/levels')
  @ApiOperation({ summary: 'Set or clear the stop-loss and target of an open simulated position' })
  setLevels(@Req() req: { user: AuthenticatedUser }, @Param('symbol') symbol: string, @Body() dto: PositionLevelsDto) {
    return this.paperService.setLevels(req.user.sub, dto.accountId, symbol, dto);
  }

  @Post('accounts/:id/evaluate-exits')
  @ApiOperation({ summary: 'Evaluate AI trailing stop-loss and targets against live market prices for open positions' })
  evaluateExits(@Req() req: { user: AuthenticatedUser }, @Param('id') id: string) {
    return this.paperService.evaluateTrailingExits(req.user.sub, id);
  }

  @Patch('accounts/:id/auto-trade')
  @ApiOperation({ summary: 'Turn server-side auto-trade on or off for a simulated portfolio' })
  setAutoTrade(@Req() req: { user: AuthenticatedUser }, @Param('id') id: string, @Body() dto: AutoTradeSettingDto) {
    return this.paperService.setAutoTrade(req.user.sub, id, dto);
  }

  @Get('accounts/:id/limit-use')
  @ApiOperation({ summary: "What the portfolio has used of today's limits" })
  limitUse(@Req() req: { user: AuthenticatedUser }, @Param('id') id: string) {
    return this.paperService.getLimitUse(req.user.sub, id);
  }

  @Get('accounts/:id/proposals')
  @ApiOperation({ summary: "Today's auto-trade buys waiting for approval" })
  listProposals(@Req() req: { user: AuthenticatedUser }, @Param('id') id: string) {
    return this.paperService.listProposals(req.user.sub, id);
  }

  @Post('proposals/:id')
  @ApiOperation({ summary: 'Approve (buy at the current price) or reject a waiting auto-trade buy' })
  decideProposal(@Req() req: { user: AuthenticatedUser }, @Param('id') id: string, @Body() dto: ProposalDecisionDto) {
    return this.paperService.decideProposal(req.user.sub, id, dto.approve);
  }

  @Patch('accounts/:id/index-desk')
  @ApiOperation({ summary: 'Settings of the index option desk for one portfolio' })
  setIndexDesk(@Req() req: { user: AuthenticatedUser }, @Param('id') id: string, @Body() dto: IndexDeskDto) {
    return this.paperService.setIndexDesk(req.user.sub, id, dto);
  }

  @Patch('accounts/:id/comeback-desk')
  @ApiOperation({ summary: 'Set how the breakout desk buys and protects for this portfolio' })
  setComeBackDesk(@Req() req: { user: AuthenticatedUser }, @Param('id') id: string, @Body() dto: ComeBackDeskDto) {
    return this.paperService.setComeBackDesk(req.user.sub, id, dto);
  }

  @Get('accounts/:id/waiting')
  @ApiOperation({ summary: "Today's setups waiting for their price" })
  listWaiting(@Req() req: { user: AuthenticatedUser }, @Param('id') id: string) {
    return this.paperService.listWaiting(req.user.sub, id);
  }

  @Delete('waiting/:id')
  @ApiOperation({ summary: 'Stop waiting for a setup' })
  cancelWaiting(@Req() req: { user: AuthenticatedUser }, @Param('id') id: string) {
    return this.paperService.cancelWaiting(req.user.sub, id);
  }

  @Post('accounts/:id/auto-trade')
  @ApiOperation({ summary: 'Run AI auto-trade cycle: check trailing exits, scan setups, and auto-enter confirmed trades' })
  runAutoTrade(
    @Req() req: { user: AuthenticatedUser },
    @Param('id') id: string,
    @Body() body?: { refreshScan?: boolean; maxEntriesPerCycle?: number },
  ) {
    return this.paperService.runAiAutoTradeCycle(req.user.sub, id, body);
  }

  @Get('fills')
  @ApiOperation({ summary: 'Read immutable paper fill & ledger entries for account' })
  listFills(@Req() req: { user: AuthenticatedUser }, @Query('accountId') accountId: string) {
    return this.paperService.listFills(req.user.sub, accountId);
  }

  @Get('positions')
  @ApiOperation({ summary: 'Read simulated positions' })
  listPositions(@Req() req: { user: AuthenticatedUser }, @Query('accountId') accountId: string) {
    return this.paperService.listPositionsWithPrices(req.user.sub, accountId);
  }
}
