import { Test } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { getModelToken } from '@nestjs/mongoose';
import { UnauthorizedException } from '@nestjs/common';
import { Types } from 'mongoose';
import { AuthService } from './auth.service';
import { User } from '../database/schemas/user.schema';
import { AuthSession } from '../database/schemas/auth-session.schema';
import { OtpChallenge } from '../database/schemas/otp-challenge.schema';
import { LoginEvent } from '../database/schemas/login-event.schema';
import { AuditService } from '../audit/audit.service';
import { UserRole, UserStatus } from '@atp/types';
import { MfaService } from '../mfa/mfa.service';
import { OtpMailer } from './otp-mailer';
import * as bcryptjs from 'bcryptjs';

describe('AuthService', () => {
  let authService: AuthService;

  const mockUserModel = {
    findOne: jest.fn(),
    findById: jest.fn(),
    create: jest.fn(),
    updateOne: jest.fn(),
  };

  const mockSessionModel = {
    create: jest.fn(),
    findById: jest.fn(),
    find: jest.fn(),
  };

  const mockOtpModel = {
    create: jest.fn(),
    findOne: jest.fn(),
  };

  const mockAuditService = {
    record: jest.fn(),
  };

  const recentLogins = jest.fn();
  const mockLoginEvents = {
    create: jest.fn(),
    find: jest.fn(() => ({ sort: () => ({ limit: recentLogins }) })),
  };

  const mockMfa = { verifyLoginCode: jest.fn() };
  const mockMailer = { available: jest.fn(), send: jest.fn() };

  beforeEach(async () => {
    jest.clearAllMocks();
    mockMailer.available.mockReturnValue(true);
    mockMailer.send.mockResolvedValue(true);
    const moduleRef = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: getModelToken(User.name), useValue: mockUserModel },
        { provide: getModelToken(AuthSession.name), useValue: mockSessionModel },
        { provide: getModelToken(OtpChallenge.name), useValue: mockOtpModel },
        { provide: getModelToken(LoginEvent.name), useValue: mockLoginEvents },
        {
          provide: JwtService,
          useValue: { signAsync: jest.fn().mockResolvedValue('signed-access-jwt') },
        },
        {
          provide: ConfigService,
          useValue: {
            get: jest.fn((_k: string, def: unknown) => def),
          },
        },
        { provide: AuditService, useValue: mockAuditService },
        { provide: MfaService, useValue: mockMfa },
        { provide: OtpMailer, useValue: mockMailer },
      ],
    }).compile();

    authService = moduleRef.get(AuthService);
  });

  describe('repeated wrong passwords', () => {
    const user = async () => ({
      _id: new Types.ObjectId(),
      email: 'a@b.com',
      status: UserStatus.ACTIVE,
      role: UserRole.FREE,
      passwordHash: await bcryptjs.hash('Right@123', 4),
    });
    const ctx = { traceId: 't' };

    it('locks the account after five failures, even for the right password', async () => {
      mockUserModel.findOne.mockResolvedValue(await user());
      recentLogins.mockResolvedValue(Array(5).fill({ outcome: 'FAILURE' }));
      await expect(authService.login({ email: 'a@b.com', password: 'Right@123' }, ctx)).rejects.toMatchObject({
        status: 429,
      });
      expect(mockLoginEvents.create).not.toHaveBeenCalled();
    });

    it('does not lock when a sign-in succeeded in between', async () => {
      mockUserModel.findOne.mockResolvedValue(await user());
      recentLogins.mockResolvedValue([{ outcome: 'SUCCESS' }, ...Array(4).fill({ outcome: 'FAILURE' })]);
      await expect(authService.login({ email: 'a@b.com', password: 'wrong' }, ctx)).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
    });
  });

  describe('email codes', () => {
    const signUp = { email: 'New@Example.com', password: 'StrongPass!123', displayName: 'New' };
    const pending = async (password = signUp.password) => ({
      _id: new Types.ObjectId(),
      email: 'new@example.com',
      status: UserStatus.PENDING_VERIFICATION,
      passwordHash: await bcryptjs.hash(password, 10),
    });

    it('emails the registration code', async () => {
      mockUserModel.findOne.mockResolvedValue(null);
      mockUserModel.create.mockResolvedValue({ _id: new Types.ObjectId() });

      await authService.register(signUp, {});

      expect(mockMailer.send).toHaveBeenCalledWith('new@example.com', expect.stringMatching(/^\d{6}$/), 'REGISTER');
    });

    it('creates no account when codes cannot be emailed', async () => {
      mockMailer.available.mockReturnValue(false);

      await expect(authService.register(signUp, {})).rejects.toThrow('not available');
      expect(mockUserModel.create).not.toHaveBeenCalled();
    });

    it('says so when the email could not be sent', async () => {
      mockUserModel.findOne.mockResolvedValue(null);
      mockUserModel.create.mockResolvedValue({ _id: new Types.ObjectId() });
      mockMailer.send.mockResolvedValue(false);

      await expect(authService.register(signUp, {})).rejects.toThrow('could not send');
    });

    it('sends a new code when an unverified user registers again with the same password', async () => {
      mockUserModel.findOne.mockResolvedValue(await pending());

      await authService.register(signUp, {});

      expect(mockUserModel.create).not.toHaveBeenCalled();
      expect(mockMailer.send).toHaveBeenCalled();
    });

    it('does not let another password take over an unverified account', async () => {
      mockUserModel.findOne.mockResolvedValue(await pending('SomethingElse!9'));

      await expect(authService.register(signUp, {})).rejects.toThrow('already exists');
      expect(mockMailer.send).not.toHaveBeenCalled();
    });

    it('resends only to unverified users and answers everyone the same way', async () => {
      mockUserModel.findOne.mockResolvedValue(await pending());
      const first = await authService.resendOtp('new@example.com');
      mockUserModel.findOne.mockResolvedValue(null);
      const second = await authService.resendOtp('nobody@example.com');

      expect(first).toEqual(second);
      expect(mockMailer.send).toHaveBeenCalledTimes(1);
    });

    it('emails the password reset code', async () => {
      mockUserModel.findOne.mockResolvedValue({ _id: new Types.ObjectId(), status: UserStatus.ACTIVE });

      await authService.forgotPassword('a@example.com', {});

      expect(mockMailer.send).toHaveBeenCalledWith('a@example.com', expect.any(String), 'RESET_PASSWORD');
    });
  });

  it('hashes and verifies passwords correctly', async () => {
    const hash = await authService.hashPassword('StrongPass!123');
    expect(hash).not.toBe('StrongPass!123');
    expect(await authService.verifyPassword('StrongPass!123', hash)).toBe(true);
    expect(await authService.verifyPassword('WrongPass!123', hash)).toBe(false);
  });

  it('rotates refresh token and revokes session on token reuse', async () => {
    const sessionId = new Types.ObjectId();
    const userId = new Types.ObjectId();
    const initialRaw = 'a'.repeat(96);
    const initialHash = authService.hashToken(initialRaw);

    const sessionDoc = {
      _id: sessionId,
      userId,
      refreshTokenHash: initialHash,
      previousTokenHashes: [] as string[],
      revoked: false,
      revokedAt: undefined as Date | undefined,
      revokedReason: undefined as string | undefined,
      lastUsedAt: new Date(),
      expiresAt: new Date(Date.now() + 86400000),
      save: jest.fn().mockResolvedValue(undefined),
    };

    mockSessionModel.findById.mockResolvedValue(sessionDoc);
    mockUserModel.findById.mockResolvedValue({
      _id: userId,
      email: 'trader@example.com',
      role: UserRole.FREE,
      status: UserStatus.ACTIVE,
    });

    const rotated = await authService.refresh(
      { refreshToken: `${sessionId.toString()}.${initialRaw}` },
      { traceId: 't-1' },
    );

    expect(rotated.accessToken).toBe('signed-access-jwt');
    expect(rotated.refreshToken).not.toBe(`${sessionId.toString()}.${initialRaw}`);
    expect(sessionDoc.previousTokenHashes).toContain(initialHash);

    // Replay the old token -> must trigger reuse detection and revoke session
    await expect(
      authService.refresh(
        { refreshToken: `${sessionId.toString()}.${initialRaw}` },
        { traceId: 't-2' },
      ),
    ).rejects.toThrow(UnauthorizedException);

    expect(sessionDoc.revoked).toBe(true);
    expect(sessionDoc.revokedReason).toBe('TOKEN_REUSE_DETECTED');
    expect(mockAuditService.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'AUTH_TOKEN_REUSE_DETECTED' }),
    );
  });

  it('rejects login for an account that has not verified its OTP', async () => {
    const hash = await authService.hashPassword('StrongPass!123');
    mockUserModel.findOne.mockResolvedValue({
      _id: new Types.ObjectId(),
      email: 'a@b.com',
      passwordHash: hash,
      status: UserStatus.PENDING_VERIFICATION,
      role: UserRole.FREE,
    });
    await expect(
      authService.login({ email: 'a@b.com', password: 'StrongPass!123' } as never, { traceId: 't', ipAddress: '1.1.1.1' } as never),
    ).rejects.toMatchObject({ response: { code: 'ACCOUNT_NOT_VERIFIED' } });
  });

  it('forgotPassword answers identically for unknown and known accounts', async () => {
    mockUserModel.findOne.mockResolvedValueOnce(null);
    const unknown = await authService.forgotPassword('nobody@x.com', { traceId: 't' } as never);
    mockUserModel.findOne.mockResolvedValueOnce({ _id: new Types.ObjectId(), status: UserStatus.ACTIVE });
    mockOtpModel.create.mockResolvedValue({});
    const known = await authService.forgotPassword('me@x.com', { traceId: 't' } as never);
    expect(unknown).toEqual(known);
    expect(mockOtpModel.create).toHaveBeenCalledTimes(1);
  });

  it('resetPassword rejects a wrong code and counts the attempt', async () => {
    const save = jest.fn();
    mockOtpModel.findOne.mockReturnValue({
      sort: () => Promise.resolve({ attempts: 0, codeHash: 'different', save }),
    });
    await expect(
      authService.resetPassword({ email: 'me@x.com', code: '123456', newPassword: 'NewPass!1234' }, { traceId: 't' } as never),
    ).rejects.toMatchObject({ response: { code: 'OTP_MISMATCH' } });
    expect(save).toHaveBeenCalled();
  });
  describe('Phase 3 Task 4: MFA step-up at login', () => {
    const password = 'Correct#Horse9';
    const ctx = { ipAddress: '127.0.0.1', traceId: 'trace-mfa' };
    const mfaUser = () => ({
      _id: new Types.ObjectId(),
      email: 'trader@example.com',
      passwordHash: bcryptjs.hashSync(password, 4),
      displayName: 'Trader',
      role: UserRole.FREE,
      status: UserStatus.ACTIVE,
      mfaEnabled: true,
      emailVerified: true,
      mobileVerified: false,
      timezone: 'Asia/Kolkata',
      preferredLanguage: 'en',
    });

    it('asks for the authenticator code when MFA is on (MFA_REQUIRED)', async () => {
      mockUserModel.findOne.mockResolvedValue(mfaUser());
      await expect(authService.login({ email: 'trader@example.com', password } as never, ctx)).rejects.toMatchObject({
        response: { code: 'MFA_REQUIRED' },
      });
    });

    it('rejects a wrong authenticator code (INVALID_MFA_CODE)', async () => {
      mockUserModel.findOne.mockResolvedValue(mfaUser());
      mockMfa.verifyLoginCode.mockResolvedValue(false);
      await expect(
        authService.login({ email: 'trader@example.com', password, mfaCode: '000000' } as never, ctx),
      ).rejects.toMatchObject({ response: { code: 'INVALID_MFA_CODE' } });
    });

    it('signs in with a correct authenticator code', async () => {
      mockUserModel.findOne.mockResolvedValue(mfaUser());
      mockMfa.verifyLoginCode.mockResolvedValue(true);
      mockSessionModel.create.mockResolvedValue({ _id: new Types.ObjectId() });
      const res = await authService.login({ email: 'trader@example.com', password, mfaCode: '123456' } as never, ctx);
      expect(res.tokens.accessToken).toBe('signed-access-jwt');
    });
  });
  describe('Phase 3 Task 5: login cancels a pending deletion (Review Focus 5)', () => {
    it('clears deletionRequestedAt when a user with a pending request signs in', async () => {
      const password = 'Correct#Horse9';
      mockUserModel.findOne.mockResolvedValue({
        _id: new Types.ObjectId(),
        email: 'back@example.com',
        passwordHash: bcryptjs.hashSync(password, 4),
        displayName: 'Back',
        role: UserRole.FREE,
        status: UserStatus.ACTIVE,
        mfaEnabled: false,
        emailVerified: true,
        mobileVerified: false,
        timezone: 'Asia/Kolkata',
        preferredLanguage: 'en',
        deletionRequestedAt: new Date('2026-12-01T00:00:00Z'),
      });
      mockSessionModel.create.mockResolvedValue({ _id: new Types.ObjectId() });

      await authService.login({ email: 'back@example.com', password } as never, { traceId: 't', ipAddress: '127.0.0.1' });

      expect(mockUserModel.updateOne).toHaveBeenCalledWith(expect.anything(), { $unset: { deletionRequestedAt: 1 } });
    });
  });
});
