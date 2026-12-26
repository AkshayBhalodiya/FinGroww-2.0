import { Body, Controller, Delete, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsArray, IsString, MaxLength, MinLength } from 'class-validator';
import { AuthenticatedUser, JwtAuthGuard } from '../common/guards/auth.guards';
import { DeveloperService } from './developer.service';

class CreateApiKeyDto {
  @IsString() @MinLength(2) @MaxLength(50) name!: string;
  @IsArray() @IsString({ each: true }) scopes!: string[];
}

@ApiTags('Developer & Tax Reports')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('api/v1')
export class DeveloperController {
  constructor(private readonly developerService: DeveloperService) {}

  @Get('reports/tax-pnl')
  @ApiOperation({ summary: 'Generate informational Tax / F&O turnover export with assumptions' })
  getTaxPnl(@Req() req: { user: AuthenticatedUser }) {
    return this.developerService.getTaxPnlReport(req.user.sub);
  }

  @Post('developer/api-keys')
  @ApiOperation({ summary: 'Create scoped developer API key (hashed at rest)' })
  createApiKey(@Req() req: { user: AuthenticatedUser }, @Body() dto: CreateApiKeyDto) {
    return this.developerService.createApiKey(req.user.sub, dto.name, dto.scopes);
  }

  @Delete('developer/api-keys/:id')
  @ApiOperation({ summary: 'Revoke developer API key' })
  revokeApiKey(@Req() req: { user: AuthenticatedUser }, @Param('id') id: string) {
    return this.developerService.revokeApiKey(req.user.sub, id);
  }
}
