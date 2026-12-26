import { Body, Controller, Delete, Get, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsEnum, IsNumber, IsOptional, IsString, Min } from 'class-validator';
import { SetupDirection } from '@atp/types';
import { AuthenticatedUser, JwtAuthGuard } from '../common/guards/auth.guards';
import { JournalService } from './journal.service';

class CreateJournalDto {
  @IsOptional() @IsString() tradeId?: string;
  @IsString() symbol!: string;
  @IsEnum(SetupDirection) direction!: SetupDirection;
  @IsNumber() @Min(0.05) entryPrice!: number;
  @IsOptional() @IsNumber() @Min(0.05) exitPrice?: number;
  @IsNumber() @Min(1) quantity!: number;
  @IsOptional() @IsNumber() @Min(0) charges?: number;
  @IsOptional() @IsString() strategyTag?: string;
  @IsOptional() @IsString() emotionTag?: string;
  @IsOptional() @IsString() mistakeTag?: string;
  @IsOptional() @IsString() notes?: string;
}

class UpdateJournalDto {
  @IsOptional() @IsNumber() @Min(0.05) exitPrice?: number;
  @IsOptional() @IsNumber() @Min(0) charges?: number;
  @IsOptional() @IsString() strategyTag?: string;
  @IsOptional() @IsString() emotionTag?: string;
  @IsOptional() @IsString() mistakeTag?: string;
  @IsOptional() @IsString() notes?: string;
}

class CloseJournalTradeDto {
  @IsNumber() @Min(0.05) exitPrice!: number;
  @IsOptional() @IsNumber() @Min(0) charges?: number;
}

class ImportPaperTradeDto {
  @IsString() paperTradeRef!: string;
  @IsString() symbol!: string;
  @IsEnum(SetupDirection) direction!: SetupDirection;
  @IsNumber() @Min(0.05) entryPrice!: number;
  @IsNumber() @Min(0.05) exitPrice!: number;
  @IsNumber() @Min(1) quantity!: number;
  @IsOptional() @IsNumber() @Min(0) charges?: number;
  @IsOptional() @IsString() notes?: string;
}

@ApiTags('TradeJournal')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('api/v1/journal')
export class JournalController {
  constructor(private readonly journalService: JournalService) {}

  @Get()
  @ApiOperation({ summary: 'List journal entries' })
  list(@Req() req: { user: AuthenticatedUser }) {
    return this.journalService.list(req.user.sub);
  }

  @Get('export')
  @ApiOperation({ summary: 'Export journal as CSV (formula-injection safe)' })
  exportCsv(@Req() req: { user: AuthenticatedUser }) {
    return this.journalService.exportCsv(req.user.sub);
  }

  @Get('summary')
  @ApiOperation({ summary: 'Basic P&L and trade counts with assumptions' })
  summary(@Req() req: { user: AuthenticatedUser }) {
    return this.journalService.summary(req.user.sub);
  }

  @Get('analytics')
  @ApiOperation({ summary: 'Journal analytics with date range, source filter, expectancy and sample size' })
  analytics(
    @Req() req: { user: AuthenticatedUser },
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('source') source?: 'MANUAL' | 'PAPER',
  ) {
    return this.journalService.analytics(req.user.sub, from, to, source);
  }

  @Get('trades')
  @ApiOperation({ summary: 'List journal trades (Blueprint alias)' })
  listTrades(@Req() req: { user: AuthenticatedUser }) {
    return this.journalService.list(req.user.sub);
  }

  @Post('trades')
  @ApiOperation({ summary: 'Create journal trade (Blueprint alias)' })
  createTrade(@Req() req: { user: AuthenticatedUser }, @Body() dto: CreateJournalDto) {
    return this.journalService.create(req.user.sub, dto);
  }

  @Post('trades/:id/close')
  @ApiOperation({ summary: 'Close journal trade once and compute net P&L' })
  closeTrade(
    @Req() req: { user: AuthenticatedUser },
    @Param('id') id: string,
    @Body() dto: CloseJournalTradeDto,
  ) {
    return this.journalService.closeTrade(req.user.sub, id, dto.exitPrice, dto.charges);
  }

  @Post('import-paper')
  @ApiOperation({ summary: 'Idempotently import a closed paper trade into TradeJournal' })
  importPaper(@Req() req: { user: AuthenticatedUser }, @Body() dto: ImportPaperTradeDto) {
    return this.journalService.importPaper(req.user.sub, dto);
  }

  @Post()
  @ApiOperation({ summary: 'Create journal entry' })
  create(@Req() req: { user: AuthenticatedUser }, @Body() dto: CreateJournalDto) {
    return this.journalService.create(req.user.sub, dto);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Read journal entry' })
  getById(@Req() req: { user: AuthenticatedUser }, @Param('id') id: string) {
    return this.journalService.getById(req.user.sub, id);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Edit journal entry' })
  update(@Req() req: { user: AuthenticatedUser }, @Param('id') id: string, @Body() dto: UpdateJournalDto) {
    return this.journalService.update(req.user.sub, id, dto);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Delete journal entry' })
  remove(@Req() req: { user: AuthenticatedUser }, @Param('id') id: string) {
    return this.journalService.remove(req.user.sub, id);
  }
}
