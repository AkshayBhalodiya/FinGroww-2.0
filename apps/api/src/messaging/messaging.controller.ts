import { Body, Controller, Delete, Get, Patch, Post, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsString, Matches } from 'class-validator';
import { AuthenticatedUser, JwtAuthGuard } from '../common/guards/auth.guards';
import { BriefingService } from './briefing.service';
import { MessagingService } from './messaging.service';

class PushTokenDto {
  @IsString() @Matches(/^Expo(nent)?PushToken\[[\w-]+\]$/) token!: string;
}

class MorningBriefingDto {
  @IsBoolean() enabled!: boolean;
}

@ApiTags('Messaging')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('api/v1')
export class MessagingController {
  constructor(
    private readonly messaging: MessagingService,
    private readonly briefing: BriefingService,
  ) {}

  @Get('briefing')
  @ApiOperation({ summary: 'Market trend, top scanner setups, open paper positions and alerts' })
  getBriefing(@Req() req: { user: AuthenticatedUser }) {
    return this.briefing.build(req.user.sub);
  }

  @Get('messaging/status')
  status(@Req() req: { user: AuthenticatedUser }) {
    return this.messaging.status(req.user.sub);
  }

  @Post('messaging/test')
  @ApiOperation({ summary: 'Send yourself a test alert on every connected channel' })
  testAlert(@Req() req: { user: AuthenticatedUser }) {
    return this.messaging.testAlert(req.user.sub);
  }

  @Post('messaging/telegram/link')
  @ApiOperation({ summary: 'Create a short-lived link that connects the user to the Telegram bot' })
  linkTelegram(@Req() req: { user: AuthenticatedUser }) {
    return this.messaging.createTelegramLink(req.user.sub);
  }

  @Delete('messaging/telegram')
  unlinkTelegram(@Req() req: { user: AuthenticatedUser }) {
    return this.messaging.unlinkTelegram(req.user.sub);
  }

  @Post('messaging/push-token')
  addPushToken(@Req() req: { user: AuthenticatedUser }, @Body() dto: PushTokenDto) {
    return this.messaging.addPushToken(req.user.sub, dto.token);
  }

  @Delete('messaging/push-token')
  removePushToken(@Req() req: { user: AuthenticatedUser }, @Body() dto: PushTokenDto) {
    return this.messaging.removePushToken(req.user.sub, dto.token);
  }

  @Patch('messaging/morning-briefing')
  setMorningBriefing(@Req() req: { user: AuthenticatedUser }, @Body() dto: MorningBriefingDto) {
    return this.messaging.setMorningBriefing(req.user.sub, dto.enabled);
  }
}
