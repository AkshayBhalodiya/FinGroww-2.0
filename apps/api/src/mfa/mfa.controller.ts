import { Body, Controller, Post, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthenticatedUser, JwtAuthGuard } from '../common/guards/auth.guards';
import { MfaService } from './mfa.service';
import { MfaCodeDto, MfaDisableDto } from './dto/mfa.dto';

@ApiTags('mfa')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('mfa')
export class MfaController {
  constructor(private readonly mfa: MfaService) {}

  @Post('enrol')
  @ApiOperation({ summary: 'Start TOTP enrolment; returns the otpauth URI and manual-entry secret' })
  enrol(@Req() req: { user: AuthenticatedUser }) {
    return this.mfa.enrol(req.user.sub);
  }

  @Post('confirm')
  @ApiOperation({ summary: 'Confirm enrolment with a code; enables MFA and returns recovery codes once' })
  confirm(@Req() req: { user: AuthenticatedUser }, @Body() dto: MfaCodeDto) {
    return this.mfa.confirm(req.user.sub, dto.code);
  }

  @Post('disable')
  @ApiOperation({ summary: 'Disable MFA (password and a code required)' })
  disable(@Req() req: { user: AuthenticatedUser }, @Body() dto: MfaDisableDto) {
    return this.mfa.disable(req.user.sub, dto.password, dto.code);
  }

  @Post('recovery/regenerate')
  @ApiOperation({ summary: 'Replace all recovery codes (authenticator code required)' })
  regenerate(@Req() req: { user: AuthenticatedUser }, @Body() dto: MfaCodeDto) {
    return this.mfa.regenerateRecoveryCodes(req.user.sub, dto.code);
  }
}
