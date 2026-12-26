import { Body, Controller, Delete, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsNumber, IsString, Min } from 'class-validator';
import { AuthenticatedUser, JwtAuthGuard } from '../common/guards/auth.guards';
import { MutualFundsService } from './mutual-funds.service';

class AddMfHoldingDto {
  @IsString() schemeCode!: string;
  @IsNumber() @Min(0.001) units!: number;
  @IsNumber() @Min(0.01) avgNav!: number;
}

@ApiTags('Mutual Funds')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('api/v1/mutual-funds')
export class MutualFundsController {
  constructor(private readonly service: MutualFundsService) {}

  @Get('catalog')
  @ApiOperation({ summary: 'Funds with score and red flags (sample data)' })
  catalog() {
    return this.service.catalog();
  }

  @Get('portfolio')
  @ApiOperation({ summary: 'My mutual-fund value, 1-day return, MF score and red flags' })
  portfolio(@Req() req: { user: AuthenticatedUser }) {
    return this.service.portfolio(req.user.sub);
  }

  @Post('holdings')
  @ApiOperation({ summary: 'Add a fund holding' })
  add(@Req() req: { user: AuthenticatedUser }, @Body() dto: AddMfHoldingDto) {
    return this.service.addHolding(req.user.sub, dto);
  }

  @Delete('holdings/:id')
  @ApiOperation({ summary: 'Remove a fund holding' })
  remove(@Req() req: { user: AuthenticatedUser }, @Param('id') id: string) {
    return this.service.removeHolding(req.user.sub, id);
  }
}
