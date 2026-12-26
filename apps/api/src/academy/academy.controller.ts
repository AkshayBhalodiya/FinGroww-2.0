import { Body, Controller, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsInt, IsOptional, Min } from 'class-validator';
import { AuthenticatedUser, JwtAuthGuard } from '../common/guards/auth.guards';
import { AcademyService } from './academy.service';

class CompleteLessonDto {
  @IsOptional() @IsInt() @Min(0) answerIndex?: number;
}

@ApiTags('Academy')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('api/v1/academy')
export class AcademyController {
  constructor(private readonly service: AcademyService) {}

  @Get('courses')
  @ApiOperation({ summary: 'Courses with lessons and my progress' })
  courses(@Req() req: { user: AuthenticatedUser }) {
    return this.service.courses(req.user.sub);
  }

  @Get('courses/:id')
  @ApiOperation({ summary: 'One course' })
  course(@Req() req: { user: AuthenticatedUser }, @Param('id') id: string) {
    return this.service.course(req.user.sub, id);
  }

  @Post('lessons/:lessonId/complete')
  @ApiOperation({ summary: 'Answer the lesson quiz; a correct answer marks the lesson complete' })
  complete(@Req() req: { user: AuthenticatedUser }, @Param('lessonId') lessonId: string, @Body() dto: CompleteLessonDto) {
    return this.service.answer(req.user.sub, lessonId, dto.answerIndex);
  }
}
