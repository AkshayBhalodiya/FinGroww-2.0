import { Body, Controller, Delete, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthService, RequestContext } from './auth.service';
import { ForgotPasswordDto, LoginDto, RefreshTokenDto, RegisterDto, ResetPasswordDto, VerifyOtpDto } from './dto/auth.dto';
import { AuthenticatedUser, JwtAuthGuard } from '../common/guards/auth.guards';
import { RequestWithTrace } from '../common/middleware/request-id.middleware';
import { clientIp } from '../common/client-ip';

@ApiTags('Auth')
@Controller('api/v1/auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  private extractContext(req: RequestWithTrace): RequestContext {
    return {
      traceId: req.traceId,
      ipAddress: clientIp(req),
      userAgent: req.headers['user-agent'],
    };
  }

  @Post('register')
  @ApiOperation({ summary: 'Register account and issue email OTP challenge' })
  register(@Body() dto: RegisterDto, @Req() req: RequestWithTrace) {
    return this.authService.register(dto, this.extractContext(req));
  }

  @Post('verify-otp')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @ApiOperation({ summary: 'Verify OTP challenge and activate account' })
  verifyOtp(@Body() dto: VerifyOtpDto, @Req() req: RequestWithTrace) {
    return this.authService.verifyOtp(dto, this.extractContext(req));
  }

  @Post('resend-otp')
  @Throttle({ default: { limit: 3, ttl: 60000 } })
  @ApiOperation({ summary: 'Email a new sign-up code (same response whether or not the account exists)' })
  resendOtp(@Body() dto: ForgotPasswordDto) {
    return this.authService.resendOtp(dto.email);
  }

  @Post('login')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @ApiOperation({ summary: 'Authenticate and issue access/refresh tokens' })
  login(@Body() dto: LoginDto, @Req() req: RequestWithTrace) {
    return this.authService.login(dto, this.extractContext(req));
  }

  @Post('refresh')
  @ApiOperation({ summary: 'Rotate refresh token and detect token reuse' })
  refresh(@Body() dto: RefreshTokenDto, @Req() req: RequestWithTrace) {
    return this.authService.refresh(dto, this.extractContext(req));
  }

  @Post('logout')
  @ApiOperation({ summary: 'Revoke current session' })
  logout(@Body() dto: RefreshTokenDto, @Req() req: RequestWithTrace) {
    return this.authService.logout(dto, this.extractContext(req));
  }

  @Post('logout-all')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Revoke every session on all devices' })
  logoutAll(@Req() req: RequestWithTrace & { user: AuthenticatedUser }) {
    return this.authService.logoutAll(req.user.sub, this.extractContext(req));
  }

  @Post('forgot-password')
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @ApiOperation({ summary: 'Request a password-reset code (same response whether or not the account exists)' })
  forgotPassword(@Body() dto: ForgotPasswordDto, @Req() req: RequestWithTrace) {
    return this.authService.forgotPassword(dto.email, this.extractContext(req));
  }

  @Post('reset-password')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @ApiOperation({ summary: 'Set a new password using the reset code; revokes all sessions' })
  resetPassword(@Body() dto: ResetPasswordDto, @Req() req: RequestWithTrace) {
    return this.authService.resetPassword(dto, this.extractContext(req));
  }

  @Get('login-history')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Last 50 sign-in attempts for the current user' })
  loginHistory(@Req() req: { user: AuthenticatedUser }) {
    return this.authService.listLoginHistory(req.user.sub);
  }

  @Delete('sessions/:id')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Revoke one of the current user\'s sessions' })
  revokeSession(@Req() req: RequestWithTrace & { user: AuthenticatedUser }, @Param('id') id: string) {
    return this.authService.revokeSession(req.user.sub, id, this.extractContext(req));
  }

  @Get('sessions')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'List active sessions for current user' })
  sessions(@Req() req: RequestWithTrace & { user: AuthenticatedUser }) {
    return this.authService.listSessions(req.user.sub);
  }
}
