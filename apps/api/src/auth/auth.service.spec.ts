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
import { AuditService } from '../audit/audit.service';
import { UserRole, UserStatus } from '@atp/types';

describe('AuthService', () => {
  let authService: AuthService;

  const mockUserModel = {
    findOne: jest.fn(),
    findById: jest.fn(),
    create: jest.fn(),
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

  beforeEach(async () => {
    jest.clearAllMocks();
    const moduleRef = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: getModelToken(User.name), useValue: mockUserModel },
        { provide: getModelToken(AuthSession.name), useValue: mockSessionModel },
        { provide: getModelToken(OtpChallenge.name), useValue: mockOtpModel },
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
      ],
    }).compile();

    authService = moduleRef.get(AuthService);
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
});
