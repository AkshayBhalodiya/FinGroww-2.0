import { Body, Controller, Get, Post, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsString, MaxLength, MinLength } from 'class-validator';
import { AuthenticatedUser, JwtAuthGuard } from '../common/guards/auth.guards';
import { CoachService } from './coach.service';

class CreateGoalDto {
  @IsString() @MinLength(2) @MaxLength(100) title!: string;
  @IsString() @MinLength(2) @MaxLength(100) targetMetric!: string;
}

@ApiTags('AI Coach')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('api/v1/coach')
export class CoachController {
  constructor(private readonly coachService: CoachService) {}

  @Get('weekly-review')
  @ApiOperation({ summary: 'Read weekly process review grounded in recorded journal data' })
  weeklyReview(@Req() req: { user: AuthenticatedUser }) {
    return this.coachService.getWeeklyReview(req.user.sub);
  }

  @Post('goals')
  @ApiOperation({ summary: 'Create learning/process goal' })
  createGoal(@Req() req: { user: AuthenticatedUser }, @Body() dto: CreateGoalDto) {
    return this.coachService.createGoal(req.user.sub, dto.title, dto.targetMetric);
  }

  @Get('insights')
  @ApiOperation({ summary: 'Read journal-derived insights and goals' })
  insights(@Req() req: { user: AuthenticatedUser }) {
    return this.coachService.getInsights(req.user.sub);
  }
}
