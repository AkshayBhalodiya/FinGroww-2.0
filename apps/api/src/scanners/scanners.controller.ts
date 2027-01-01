import { Body, Controller, Delete, Get, Param, Patch, Post, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsArray, IsBoolean, IsEnum, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { LogicalOperator, ScannerCondition } from '@atp/types';
import { AuthenticatedUser, JwtAuthGuard } from '../common/guards/auth.guards';
import { ScannersService } from './scanners.service';

class CreateScannerDto {
  @IsString() @MinLength(2) @MaxLength(60) name!: string;
  @IsOptional() @IsString() universe?: string;
  @IsEnum(LogicalOperator) operator!: LogicalOperator;
  @IsArray() conditions!: ScannerCondition[];
}

class UpdateScannerDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(60) name?: string;
  @IsOptional() @IsEnum(LogicalOperator) operator?: LogicalOperator;
  @IsOptional() @IsArray() conditions?: ScannerCondition[];
  @IsOptional() @IsBoolean() alertEnabled?: boolean;
}

@ApiTags('Scanners')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('api/v1/scanners')
export class ScannersController {
  constructor(private readonly scannersService: ScannersService) {}

  @Get()
  @ApiOperation({ summary: 'List user scanner definitions' })
  list(@Req() req: { user: AuthenticatedUser }) {
    return this.scannersService.list(req.user.sub);
  }

  @Post()
  @ApiOperation({ summary: 'Create custom AND/OR scanner' })
  create(@Req() req: { user: AuthenticatedUser }, @Body() dto: CreateScannerDto) {
    return this.scannersService.create(req.user.sub, dto);
  }

  @Get('presets')
  @ApiOperation({ summary: 'List ready-made screeners with free/premium tier and stock counts' })
  listPresets(@Req() req: { user: AuthenticatedUser }) {
    return this.scannersService.listPresets(req.user.role);
  }

  @Get('presets/:presetId/run')
  @ApiOperation({ summary: 'Run a ready-made screener (premium ones need a Premium plan)' })
  runPreset(@Req() req: { user: AuthenticatedUser }, @Param('presetId') presetId: string) {
    return this.scannersService.runPreset(presetId, req.user.role);
  }

  @Get('long-term')
  @ApiOperation({ summary: 'Stocks ranked on their daily price record' })
  longTerm() {
    return this.scannersService.longTermPicks();
  }

  @Get('long-term/record')
  @ApiOperation({ summary: 'Past top-ranked stocks against their price now' })
  longTermRecord() {
    return this.scannersService.longTermRecord();
  }

  @Get('runs/:runId')
  @ApiOperation({ summary: 'Read scanner run results' })
  getRun(@Req() req: { user: AuthenticatedUser }, @Param('runId') runId: string) {
    return this.scannersService.getRun(req.user.sub, runId);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Read scanner definition' })
  getById(@Req() req: { user: AuthenticatedUser }, @Param('id') id: string) {
    return this.scannersService.getById(req.user.sub, id);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update scanner definition' })
  update(@Req() req: { user: AuthenticatedUser }, @Param('id') id: string, @Body() dto: UpdateScannerDto) {
    return this.scannersService.update(req.user.sub, id, dto);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Delete scanner definition' })
  remove(@Req() req: { user: AuthenticatedUser }, @Param('id') id: string) {
    return this.scannersService.remove(req.user.sub, id);
  }

  @Post(':id/run')
  @ApiOperation({ summary: 'Execute scanner against snapshot' })
  run(@Req() req: { user: AuthenticatedUser }, @Param('id') id: string) {
    return this.scannersService.run(req.user.sub, id);
  }
}
