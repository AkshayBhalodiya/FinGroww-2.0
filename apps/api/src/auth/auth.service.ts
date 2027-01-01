import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException, ServiceUnavailableException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Model, Types } from 'mongoose';
import * as bcrypt from 'bcryptjs';
import { createHash, randomBytes, randomInt } from 'crypto';
import {
  AuthResponse,
  AuthSessionSummary,
  AuthTokens,
  OtpChannel,
  OtpPurpose,
  UserProfile,
  UserRole,
  UserStatus,
} from '@atp/types';
import { User, UserDocument } from '../database/schemas/user.schema';
import { AuthSession, AuthSessionDocument } from '../database/schemas/auth-session.schema';
import { OtpChallenge, OtpChallengeDocument } from '../database/schemas/otp-challenge.schema';
import { LoginEvent, LoginEventDocument } from '../database/schemas/login-event.schema';
import { AuditService } from '../audit/audit.service';
import { MfaService } from '../mfa/mfa.service';
import { OtpMailer } from './otp-mailer';
import { LoginDto, RefreshTokenDto, RegisterDto, VerifyOtpDto } from './dto/auth.dto';

export interface RequestContext {
  traceId?: string;
  ipAddress?: string;
  userAgent?: string;
}

const MAX_FAILED_LOGINS = 5;
const LOCK_WINDOW_MS = 15 * 60_000;

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    @InjectModel(User.name) private readonly userModel: Model<UserDocument>,
    @InjectModel(AuthSession.name) private readonly sessionModel: Model<AuthSessionDocument>,
    @InjectModel(OtpChallenge.name) private readonly otpModel: Model<OtpChallengeDocument>,
    @InjectModel(LoginEvent.name) private readonly loginEventModel: Model<LoginEventDocument>,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly auditService: AuditService,
    private readonly mfa: MfaService,
    private readonly mailer: OtpMailer,
  ) {}

  /** Creates a challenge and emails its code. False when the email did not go out. */
  private async issueOtp(email: string, purpose: OtpPurpose.REGISTER | OtpPurpose.RESET_PASSWORD): Promise<boolean> {
    const code = randomInt(100000, 999999).toString();
    await this.otpModel.create({
      identifier: email,
      channel: OtpChannel.EMAIL,
      purpose,
      codeHash: this.hashToken(code),
      expiresAt: new Date(Date.now() + this.configService.get<number>('otpExpirySeconds', 300) * 1000),
    });
    return this.mailer.send(email, code, purpose === OtpPurpose.REGISTER ? 'REGISTER' : 'RESET_PASSWORD');
  }

  private async sendRegistrationCode(email: string): Promise<void> {
    if (!(await this.issueOtp(email, OtpPurpose.REGISTER))) {
      throw new ServiceUnavailableException({
        code: 'OTP_EMAIL_FAILED',
        message: 'We could not send the code email. Please try again in a few minutes.',
      });
    }
  }

  /** A new sign-up code for an unverified account. Answers the same way for every address. */
  async resendOtp(email: string): Promise<{ message: string }> {
    const normalizedEmail = email.toLowerCase().trim();
    const user = await this.userModel.findOne({ email: normalizedEmail });
    if (user?.status === UserStatus.PENDING_VERIFICATION) await this.issueOtp(normalizedEmail, OtpPurpose.REGISTER);
    return { message: 'If the account is waiting for verification, a new code has been sent.' };
  }

  hashToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }

  async hashPassword(password: string): Promise<string> {
    return bcrypt.hash(password, 10);
  }

  async verifyPassword(password: string, hash: string): Promise<boolean> {
    return bcrypt.compare(password, hash);
  }

  private toUserProfile(user: UserDocument): UserProfile {
    return {
      id: user._id.toString(),
      email: user.email,
      mobile: user.mobile,
      displayName: user.displayName,
      jobTitle: user.jobTitle,
      role: user.role,
      status: user.status,
      preferredLanguage: user.preferredLanguage,
      timezone: user.timezone,
      emailVerified: user.emailVerified,
      mobileVerified: user.mobileVerified,
      createdAt: (user as unknown as { createdAt: Date }).createdAt?.toISOString() ?? new Date().toISOString(),
    };
  }

  private getRefreshExpiryDate(): Date {
    const raw = this.configService.get<string>('jwtRefreshExpiresIn', '7d');
    const days = raw.endsWith('d') ? parseInt(raw.slice(0, -1), 10) || 7 : 7;
    return new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  }

  private async issueTokensForUser(
    user: UserDocument,
    deviceName: string,
    ctx: RequestContext,
  ): Promise<AuthTokens> {
    const rawRefreshToken = randomBytes(48).toString('hex');
    const refreshTokenHash = this.hashToken(rawRefreshToken);
    const expiresAt = this.getRefreshExpiryDate();

    const session = await this.sessionModel.create({
      userId: user._id,
      refreshTokenHash,
      deviceName,
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      lastUsedAt: new Date(),
      expiresAt,
      revoked: false,
      previousTokenHashes: [],
    });

    const accessToken = await this.jwtService.signAsync({
      sub: user._id.toString(),
      email: user.email,
      role: user.role,
      sessionId: session._id.toString(),
    });

    return {
      accessToken,
      refreshToken: `${session._id.toString()}.${rawRefreshToken}`,
      expiresIn: this.configService.get<string>('jwtAccessExpiresIn', '15m'),
    };
  }

  async register(dto: RegisterDto, ctx: RequestContext): Promise<{ message: string; userId: string }> {
    const normalizedEmail = dto.email.toLowerCase().trim();
    if (!this.mailer.available()) {
      throw new ServiceUnavailableException({
        code: 'REGISTRATION_UNAVAILABLE',
        message: 'New sign-ups are not available right now: email is not set up',
      });
    }
    const existing = await this.userModel.findOne({
      $or: [
        { email: normalizedEmail },
        ...(dto.mobile ? [{ mobile: dto.mobile.trim() }] : []),
      ],
    });

    if (existing) {
      // Someone who never got or lost the code may ask again, but only with the password they set.
      if (
        existing.status === UserStatus.PENDING_VERIFICATION &&
        existing.email === normalizedEmail &&
        (await this.verifyPassword(dto.password, existing.passwordHash))
      ) {
        await this.sendRegistrationCode(normalizedEmail);
        return { message: 'We sent a new code. Please verify it to activate.', userId: existing._id.toString() };
      }
      throw new ConflictException({
        code: 'ACCOUNT_EXISTS',
        message: 'An account with this email or mobile already exists',
      });
    }

    const passwordHash = await this.hashPassword(dto.password);
    const user = await this.userModel.create({
      email: normalizedEmail,
      mobile: dto.mobile?.trim(),
      passwordHash,
      displayName: dto.displayName.trim(),
      role: UserRole.FREE,
      status: UserStatus.PENDING_VERIFICATION,
    });

    await this.auditService.record({
      actorId: user._id.toString(),
      action: 'AUTH_REGISTER',
      targetType: 'User',
      targetId: user._id.toString(),
      traceId: ctx.traceId,
      ipAddress: ctx.ipAddress,
    });

    await this.sendRegistrationCode(normalizedEmail);

    return {
      message: 'Account created. Please verify your OTP to activate.',
      userId: user._id.toString(),
    };
  }

  async verifyOtp(dto: VerifyOtpDto, ctx: RequestContext): Promise<AuthResponse> {
    if (dto.purpose !== OtpPurpose.REGISTER) {
      throw new BadRequestException({
        code: 'UNSUPPORTED_OTP_PURPOSE',
        message: 'Use /auth/reset-password for password-reset codes',
      });
    }
    const identifier = dto.identifier.toLowerCase().trim();
    const challenge = await this.otpModel
      .findOne({
        identifier,
        purpose: dto.purpose,
        consumed: false,
        expiresAt: { $gt: new Date() },
      })
      .sort({ createdAt: -1 });

    if (!challenge) {
      throw new BadRequestException({
        code: 'OTP_INVALID_OR_EXPIRED',
        message: 'OTP challenge not found or expired',
      });
    }

    if (challenge.attempts >= 5) {
      throw new BadRequestException({
        code: 'OTP_MAX_ATTEMPTS',
        message: 'Maximum OTP verification attempts exceeded',
      });
    }

    if (challenge.codeHash !== this.hashToken(dto.code)) {
      challenge.attempts += 1;
      await challenge.save();
      throw new BadRequestException({
        code: 'OTP_MISMATCH',
        message: 'Invalid OTP code',
      });
    }

    challenge.consumed = true;
    await challenge.save();

    const user = await this.userModel.findOne({ email: identifier });
    if (!user) {
      throw new UnauthorizedException({ code: 'USER_NOT_FOUND', message: 'User not found' });
    }

    user.emailVerified = true;
    if (user.status === UserStatus.PENDING_VERIFICATION) {
      user.status = UserStatus.ACTIVE;
    }
    await user.save();

    const tokens = await this.issueTokensForUser(user, 'Initial Verification', ctx);

    await this.auditService.record({
      actorId: user._id.toString(),
      action: 'AUTH_VERIFY_OTP',
      targetType: 'User',
      targetId: user._id.toString(),
      traceId: ctx.traceId,
      ipAddress: ctx.ipAddress,
    });

    return {
      user: this.toUserProfile(user),
      tokens,
    };
  }

  async login(dto: LoginDto, ctx: RequestContext): Promise<AuthResponse> {
    const normalizedEmail = dto.email.toLowerCase().trim();
    const user = await this.userModel.findOne({ email: normalizedEmail });

    if (user) await this.assertNotLocked(user);

    if (!user || !(await this.verifyPassword(dto.password, user.passwordHash))) {
      if (user) await this.recordLoginEvent(user._id, 'FAILURE', ctx);
      await this.auditService.record({
        action: 'AUTH_LOGIN_FAILED',
        targetType: 'User',
        traceId: ctx.traceId,
        ipAddress: ctx.ipAddress,
        metadata: { email: normalizedEmail },
      });
      throw new UnauthorizedException({
        code: 'INVALID_CREDENTIALS',
        message: 'Invalid email or password',
      });
    }

    if (user.status === UserStatus.SUSPENDED) {
      throw new UnauthorizedException({
        code: 'ACCOUNT_SUSPENDED',
        message: 'Account is suspended',
      });
    }

    if (user.status === UserStatus.PENDING_VERIFICATION) {
      throw new UnauthorizedException({
        code: 'ACCOUNT_NOT_VERIFIED',
        message: 'Please verify your OTP to activate the account before signing in',
      });
    }

    // Phase 3 Task 4: MFA step-up. A TOTP code or an unused recovery code is required when MFA is on.
    if (user.mfaEnabled) {
      if (!dto.mfaCode) {
        throw new UnauthorizedException({ code: 'MFA_REQUIRED', message: 'Enter your authenticator code' });
      }
      if (!(await this.mfa.verifyLoginCode(user, dto.mfaCode))) {
        await this.recordLoginEvent(user._id, 'FAILURE', ctx);
        await this.auditService.record({
          actorId: user._id.toString(),
          action: 'AUTH_LOGIN_MFA_FAILED',
          targetType: 'User',
          targetId: user._id.toString(),
          traceId: ctx.traceId,
          ipAddress: ctx.ipAddress,
        });
        throw new UnauthorizedException({ code: 'INVALID_MFA_CODE', message: 'Invalid authenticator or recovery code' });
      }
    }

    // Phase 3 D4: signing in during the grace period keeps the account and cancels the pending deletion.
    if (user.deletionRequestedAt) {
      await this.userModel.updateOne({ _id: user._id }, { $unset: { deletionRequestedAt: 1 } });
      await this.auditService.record({
        actorId: user._id.toString(),
        action: 'USER_DELETION_CANCELLED',
        targetType: 'User',
        targetId: user._id.toString(),
        traceId: ctx.traceId,
        ipAddress: ctx.ipAddress,
      });
    }

    const tokens = await this.issueTokensForUser(user, dto.deviceName ?? 'Web/Mobile Client', ctx);
    await this.recordLoginEvent(user._id, 'SUCCESS', ctx);

    await this.auditService.record({
      actorId: user._id.toString(),
      action: 'AUTH_LOGIN',
      targetType: 'User',
      targetId: user._id.toString(),
      traceId: ctx.traceId,
      ipAddress: ctx.ipAddress,
    });

    return {
      user: this.toUserProfile(user),
      tokens,
    };
  }

  async refresh(dto: RefreshTokenDto, ctx: RequestContext): Promise<AuthTokens> {
    const parts = dto.refreshToken.split('.');
    if (parts.length !== 2 || !Types.ObjectId.isValid(parts[0])) {
      throw new UnauthorizedException({
        code: 'INVALID_REFRESH_TOKEN',
        message: 'Malformed refresh token',
      });
    }

    const [sessionId, rawSecret] = parts;
    const incomingHash = this.hashToken(rawSecret);

    const session = await this.sessionModel.findById(sessionId);
    if (!session || session.revoked || session.expiresAt <= new Date()) {
      throw new UnauthorizedException({
        code: 'SESSION_INVALID',
        message: 'Session is expired or revoked',
      });
    }

    // Reuse detection: if an already-rotated token is replayed, revoke entire session
    if (session.previousTokenHashes.includes(incomingHash)) {
      session.revoked = true;
      session.revokedAt = new Date();
      session.revokedReason = 'TOKEN_REUSE_DETECTED';
      await session.save();

      await this.auditService.record({
        actorId: session.userId.toString(),
        action: 'AUTH_TOKEN_REUSE_DETECTED',
        targetType: 'AuthSession',
        targetId: session._id.toString(),
        traceId: ctx.traceId,
        ipAddress: ctx.ipAddress,
      });

      throw new UnauthorizedException({
        code: 'TOKEN_REUSE_DETECTED',
        message: 'Refresh token reuse detected; session revoked',
      });
    }

    if (session.refreshTokenHash !== incomingHash) {
      throw new UnauthorizedException({
        code: 'INVALID_REFRESH_TOKEN',
        message: 'Invalid refresh token',
      });
    }

    const user = await this.userModel.findById(session.userId);
    if (!user || user.status === UserStatus.SUSPENDED) {
      throw new UnauthorizedException({
        code: 'USER_UNAVAILABLE',
        message: 'User account is unavailable',
      });
    }

    const nextRawRefresh = randomBytes(48).toString('hex');
    const nextHash = this.hashToken(nextRawRefresh);

    session.previousTokenHashes = [...session.previousTokenHashes.slice(-9), session.refreshTokenHash];
    session.refreshTokenHash = nextHash;
    session.lastUsedAt = new Date();
    session.expiresAt = this.getRefreshExpiryDate();
    await session.save();

    const accessToken = await this.jwtService.signAsync({
      sub: user._id.toString(),
      email: user.email,
      role: user.role,
      sessionId: session._id.toString(),
    });

    return {
      accessToken,
      refreshToken: `${session._id.toString()}.${nextRawRefresh}`,
      expiresIn: this.configService.get<string>('jwtAccessExpiresIn', '15m'),
    };
  }

  async logout(dto: RefreshTokenDto, ctx: RequestContext): Promise<{ revoked: boolean }> {
    const parts = dto.refreshToken.split('.');
    if (parts.length !== 2 || !Types.ObjectId.isValid(parts[0])) {
      return { revoked: false };
    }

    const [sessionId, rawSecret] = parts;
    const session = await this.sessionModel.findById(sessionId);
    if (!session || session.refreshTokenHash !== this.hashToken(rawSecret)) {
      return { revoked: false };
    }

    session.revoked = true;
    session.revokedAt = new Date();
    session.revokedReason = 'USER_LOGOUT';
    await session.save();

    await this.auditService.record({
      actorId: session.userId.toString(),
      action: 'AUTH_LOGOUT',
      targetType: 'AuthSession',
      targetId: session._id.toString(),
      traceId: ctx.traceId,
      ipAddress: ctx.ipAddress,
    });

    return { revoked: true };
  }

  async listSessions(userId: string): Promise<AuthSessionSummary[]> {
    const sessions = await this.sessionModel
      .find({
        userId: new Types.ObjectId(userId),
        revoked: false,
        expiresAt: { $gt: new Date() },
      })
      .sort({ lastUsedAt: -1 });

    return sessions.map((s) => ({
      id: s._id.toString(),
      deviceName: s.deviceName,
      ipAddress: s.ipAddress,
      userAgent: s.userAgent,
      lastUsedAt: s.lastUsedAt.toISOString(),
      expiresAt: s.expiresAt.toISOString(),
      createdAt: (s as unknown as { createdAt: Date }).createdAt?.toISOString() ?? s.lastUsedAt.toISOString(),
    }));
  }

  /**
   * After repeated wrong sign-ins the account refuses further tries for a while, whatever address they come
   * from. Attempts made while locked are not recorded, so the lock always ends.
   */
  private async assertNotLocked(user: UserDocument): Promise<void> {
    const since = new Date(Math.max(Date.now() - LOCK_WINDOW_MS, user.passwordChangedAt?.getTime() ?? 0));
    const recent = await this.loginEventModel
      .find({ userId: user._id, createdAt: { $gt: since } })
      .sort({ createdAt: -1 })
      .limit(MAX_FAILED_LOGINS);
    if (recent.length >= MAX_FAILED_LOGINS && recent.every((e) => e.outcome === 'FAILURE')) {
      throw new HttpException(
        { code: 'ACCOUNT_LOCKED', message: 'Too many wrong attempts. Try again in 15 minutes, or reset your password.' },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  private async recordLoginEvent(userId: Types.ObjectId, outcome: 'SUCCESS' | 'FAILURE', ctx: RequestContext): Promise<void> {
    await this.loginEventModel.create({ userId, outcome, ipAddress: ctx.ipAddress, userAgent: ctx.userAgent });
  }

  /** The caller's last 50 sign-in attempts, newest first (Phase 5 Task 3). */
  async listLoginHistory(userId: string): Promise<{ id: string; outcome: string; ipAddress?: string; userAgent?: string; createdAt: string }[]> {
    const docs = await this.loginEventModel
      .find({ userId: new Types.ObjectId(userId) })
      .sort({ createdAt: -1 })
      .limit(50);
    return docs.map((doc) => ({
      id: doc._id.toString(),
      outcome: doc.outcome,
      ipAddress: doc.ipAddress,
      userAgent: doc.userAgent,
      createdAt: doc.createdAt.toISOString(),
    }));
  }

  /** Revokes one of the caller's own live sessions. Anything else (someone else's, revoked, unknown) is 404. */
  async revokeSession(userId: string, sessionId: string, ctx: RequestContext): Promise<{ revoked: boolean }> {
    const notFound = new NotFoundException({ code: 'SESSION_NOT_FOUND', message: 'Session not found' });
    if (!Types.ObjectId.isValid(sessionId)) throw notFound;
    const session = await this.sessionModel.findOneAndUpdate(
      { _id: new Types.ObjectId(sessionId), userId: new Types.ObjectId(userId), revoked: false },
      { $set: { revoked: true, revokedAt: new Date(), revokedReason: 'USER_REVOKED' } },
    );
    if (!session) throw notFound;
    await this.auditService.record({
      actorId: userId,
      action: 'AUTH_SESSION_REVOKED',
      targetType: 'AuthSession',
      targetId: sessionId,
      traceId: ctx.traceId,
      ipAddress: ctx.ipAddress,
    });
    return { revoked: true };
  }

  async logoutAll(userId: string, ctx: RequestContext): Promise<{ revokedSessions: number }> {
    const res = await this.sessionModel.updateMany(
      { userId: new Types.ObjectId(userId), revoked: false },
      { $set: { revoked: true, revokedAt: new Date(), revokedReason: 'USER_LOGOUT_ALL' } },
    );
    await this.auditService.record({
      actorId: userId,
      action: 'AUTH_LOGOUT_ALL',
      targetType: 'User',
      targetId: userId,
      traceId: ctx.traceId,
      ipAddress: ctx.ipAddress,
    });
    return { revokedSessions: res.modifiedCount };
  }

  /** Always answers the same way so the endpoint cannot be used to discover registered emails. */
  async forgotPassword(email: string, ctx: RequestContext): Promise<{ message: string }> {
    const normalizedEmail = email.toLowerCase().trim();
    const user = await this.userModel.findOne({ email: normalizedEmail });
    if (user && user.status !== UserStatus.SUSPENDED) {
      // Not awaited: the response time must not reveal whether the account exists.
      void this.issueOtp(normalizedEmail, OtpPurpose.RESET_PASSWORD).catch(() => undefined);
      await this.auditService.record({
        actorId: user._id.toString(),
        action: 'AUTH_PASSWORD_RESET_REQUESTED',
        targetType: 'User',
        targetId: user._id.toString(),
        traceId: ctx.traceId,
        ipAddress: ctx.ipAddress,
      });
    }
    return { message: 'If the account exists, a reset code has been sent.' };
  }

  async resetPassword(
    dto: { email: string; code: string; newPassword: string },
    ctx: RequestContext,
  ): Promise<{ reset: boolean }> {
    const identifier = dto.email.toLowerCase().trim();
    const challenge = await this.otpModel
      .findOne({ identifier, purpose: OtpPurpose.RESET_PASSWORD, consumed: false, expiresAt: { $gt: new Date() } })
      .sort({ createdAt: -1 });
    if (!challenge) {
      throw new BadRequestException({ code: 'OTP_INVALID_OR_EXPIRED', message: 'Reset code not found or expired' });
    }
    if (challenge.attempts >= 5) {
      throw new BadRequestException({ code: 'OTP_MAX_ATTEMPTS', message: 'Maximum attempts exceeded; request a new code' });
    }
    if (challenge.codeHash !== this.hashToken(dto.code)) {
      challenge.attempts += 1;
      await challenge.save();
      throw new BadRequestException({ code: 'OTP_MISMATCH', message: 'Invalid reset code' });
    }
    const user = await this.userModel.findOne({ email: identifier });
    if (!user) {
      throw new BadRequestException({ code: 'OTP_INVALID_OR_EXPIRED', message: 'Reset code not found or expired' });
    }
    challenge.consumed = true;
    await challenge.save();

    user.passwordHash = await this.hashPassword(dto.newPassword);
    user.emailVerified = true;
    user.passwordChangedAt = new Date();
    if (user.status === UserStatus.PENDING_VERIFICATION) user.status = UserStatus.ACTIVE;
    await user.save();

    // A reset invalidates every existing session.
    await this.sessionModel.updateMany(
      { userId: user._id, revoked: false },
      { $set: { revoked: true, revokedAt: new Date(), revokedReason: 'PASSWORD_RESET' } },
    );
    await this.auditService.record({
      actorId: user._id.toString(),
      action: 'AUTH_PASSWORD_RESET',
      targetType: 'User',
      targetId: user._id.toString(),
      traceId: ctx.traceId,
      ipAddress: ctx.ipAddress,
    });
    return { reset: true };
  }
}
