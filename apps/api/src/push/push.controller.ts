import { Body, Controller, Delete, Get, Post, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsDefined, IsString, MaxLength, ValidateNested } from 'class-validator';
import { AuthenticatedUser, JwtAuthGuard } from '../common/guards/auth.guards';
import { PushService } from './push.service';

class PushKeysDto {
  @IsString() @MaxLength(200) p256dh!: string;
  @IsString() @MaxLength(100) auth!: string;
}

class SubscribeDto {
  @IsString() @MaxLength(1000) endpoint!: string;
  @IsDefined() @ValidateNested() @Type(() => PushKeysDto) keys!: PushKeysDto;
}

class UnsubscribeDto {
  @IsString() @MaxLength(1000) endpoint!: string;
}

@ApiTags('Push notifications')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('api/v1/push')
export class PushController {
  constructor(private readonly push: PushService) {}

  @Get('public-key')
  @ApiOperation({ summary: 'Key the browser needs to subscribe; null when push is off' })
  publicKey() {
    return { publicKey: this.push.publicKey() };
  }

  @Post('subscriptions')
  @ApiOperation({ summary: 'Send notifications to this browser' })
  subscribe(@Req() req: { user: AuthenticatedUser }, @Body() dto: SubscribeDto) {
    return this.push.subscribe(req.user.sub, dto.endpoint, dto.keys.p256dh, dto.keys.auth);
  }

  @Delete('subscriptions')
  @ApiOperation({ summary: 'Stop notifications for this browser' })
  unsubscribe(@Req() req: { user: AuthenticatedUser }, @Body() dto: UnsubscribeDto) {
    return this.push.unsubscribe(req.user.sub, dto.endpoint);
  }
}
