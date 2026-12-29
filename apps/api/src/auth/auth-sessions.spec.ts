import { Test } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { getModelToken } from '@nestjs/mongoose';
import { NotFoundException } from '@nestjs/common';
import { Types } from 'mongoose';
import * as bcryptjs from 'bcryptjs';
import { UserRole, UserStatus } from '@atp/types';
import { AuthService } from './auth.service';
import { User } from '../database/schemas/user.schema';
import { AuthSession } from '../database/schemas/auth-session.schema';
import { OtpChallenge } from '../database/schemas/otp-challenge.schema';
import { LoginEvent } from '../database/schemas/login-event.schema';
import { AuditService } from '../audit/audit.service';
import { MfaService } from '../mfa/mfa.service';
import { OtpMailer } from './otp-mailer';

describe('login history and single-session revoke (Phase 5 Task 3)', () => {
  let authService: AuthService;
  const password = 'Correct#Horse9';
  const userId = new Types.ObjectId();
  const ctx = { traceId: 't', ipAddress: '1.1.1.1', userAgent: 'TestAgent/1.0' };

  const mockUserModel = { findOne: jest.fn(), findById: jest.fn(), updateOne: jest.fn() };
  const mockSessionModel = { create: jest.fn(), find: jest.fn(), findOneAndUpdate: jest.fn() };
  const mockOtpModel = { create: jest.fn(), findOne: jest.fn() };
  const mockLoginEventModel = { create: jest.fn(), find: jest.fn() };
  const mockAuditService = { record: jest.fn() };

  const activeUser = () => ({
    _id: userId,
    email: 'trader@example.com',
    passwordHash: bcryptjs.hashSync(password, 4),
    displayName: 'Trader',
    role: UserRole.FREE,
    status: UserStatus.ACTIVE,
    mfaEnabled: false,
    emailVerified: true,
    mobileVerified: false,
    timezone: 'Asia/Kolkata',
    preferredLanguage: 'en',
  });

  beforeEach(async () => {
    jest.clearAllMocks();
    mockLoginEventModel.find.mockReturnValue({ sort: () => ({ limit: async () => [] }) });
    mockAuditService.record.mockResolvedValue(undefined);
    mockSessionModel.create.mockResolvedValue({ _id: new Types.ObjectId() });
    const moduleRef = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: getModelToken(User.name), useValue: mockUserModel },
        { provide: getModelToken(AuthSession.name), useValue: mockSessionModel },
        { provide: getModelToken(OtpChallenge.name), useValue: mockOtpModel },
        { provide: getModelToken(LoginEvent.name), useValue: mockLoginEventModel },
        { provide: JwtService, useValue: { signAsync: jest.fn().mockResolvedValue('signed-access-jwt') } },
        { provide: ConfigService, useValue: { get: jest.fn((_k: string, def: unknown) => def) } },
        { provide: AuditService, useValue: mockAuditService },
        { provide: MfaService, useValue: { verifyLoginCode: jest.fn() } },
        { provide: OtpMailer, useValue: { available: () => true, send: jest.fn().mockResolvedValue(true) } },
      ],
    }).compile();
    authService = moduleRef.get(AuthService);
  });

  describe('login events', () => {
    it('writes one SUCCESS event for the user, with ip and user agent, and no secret', async () => {
      mockUserModel.findOne.mockResolvedValue(activeUser());

      await authService.login({ email: 'trader@example.com', password } as never, ctx);

      expect(mockLoginEventModel.create).toHaveBeenCalledTimes(1);
      const event = mockLoginEventModel.create.mock.calls[0][0];
      expect(event).toMatchObject({ userId, outcome: 'SUCCESS', ipAddress: '1.1.1.1', userAgent: 'TestAgent/1.0' });
      expect(JSON.stringify(event)).not.toContain(password);
      expect(JSON.stringify(event)).not.toContain('passwordHash');
    });

    it('writes one FAILURE event for a known user with a wrong password', async () => {
      mockUserModel.findOne.mockResolvedValue(activeUser());

      await expect(authService.login({ email: 'trader@example.com', password: 'wrong' } as never, ctx)).rejects.toMatchObject({
        response: { code: 'INVALID_CREDENTIALS' },
      });

      expect(mockLoginEventModel.create).toHaveBeenCalledWith(expect.objectContaining({ userId, outcome: 'FAILURE' }));
    });

    it('writes no event for an unknown email, because there is no user to attach it to', async () => {
      mockUserModel.findOne.mockResolvedValue(null);

      await expect(authService.login({ email: 'nobody@example.com', password } as never, ctx)).rejects.toMatchObject({
        response: { code: 'INVALID_CREDENTIALS' },
      });

      expect(mockLoginEventModel.create).not.toHaveBeenCalled();
    });
  });

  describe('login history', () => {
    it('reads only the caller\'s events, newest first, capped at 50', async () => {
      const limit = jest.fn().mockResolvedValue([
        { _id: new Types.ObjectId(), outcome: 'SUCCESS', ipAddress: '1.1.1.1', userAgent: 'A', createdAt: new Date('2026-12-26T04:00:00Z') },
      ]);
      const sort = jest.fn(() => ({ limit }));
      mockLoginEventModel.find.mockReturnValue({ sort });

      const history = await authService.listLoginHistory(userId.toString());

      expect(mockLoginEventModel.find).toHaveBeenCalledWith({ userId: new Types.ObjectId(userId.toString()) });
      expect(sort).toHaveBeenCalledWith({ createdAt: -1 });
      expect(limit).toHaveBeenCalledWith(50);
      expect(history).toEqual([
        { id: expect.any(String), outcome: 'SUCCESS', ipAddress: '1.1.1.1', userAgent: 'A', createdAt: '2026-12-26T04:00:00.000Z' },
      ]);
    });
  });

  describe('revoke one session', () => {
    it('revokes the caller\'s own live session', async () => {
      const sessionId = new Types.ObjectId();
      mockSessionModel.findOneAndUpdate.mockResolvedValue({ _id: sessionId });

      await expect(authService.revokeSession(userId.toString(), sessionId.toString(), ctx)).resolves.toEqual({ revoked: true });

      expect(mockSessionModel.findOneAndUpdate).toHaveBeenCalledWith(
        { _id: sessionId, userId, revoked: false },
        { $set: expect.objectContaining({ revoked: true, revokedReason: 'USER_REVOKED' }) },
      );
    });

    it('answers 404 when the session belongs to someone else, is already revoked, or does not exist (Review Focus 3, 4)', async () => {
      mockSessionModel.findOneAndUpdate.mockResolvedValue(null);

      await expect(authService.revokeSession(userId.toString(), new Types.ObjectId().toString(), ctx)).rejects.toBeInstanceOf(NotFoundException);
      await expect(authService.revokeSession(userId.toString(), new Types.ObjectId().toString(), ctx)).rejects.toMatchObject({
        response: { code: 'SESSION_NOT_FOUND' },
      });
    });

    it('answers 404 without querying when the id is not a valid ObjectId', async () => {
      await expect(authService.revokeSession(userId.toString(), 'not-an-id', ctx)).rejects.toMatchObject({
        response: { code: 'SESSION_NOT_FOUND' },
      });
      expect(mockSessionModel.findOneAndUpdate).not.toHaveBeenCalled();
    });
  });
});
