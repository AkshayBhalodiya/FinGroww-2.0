import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { JwtAuthGuard, RolesGuard } from './auth.guards';
import { UserRole } from '@atp/types';

describe('Auth Guards', () => {
  it('JwtAuthGuard rejects missing bearer token', async () => {
    const guard = new JwtAuthGuard({ verifyAsync: jest.fn() } as unknown as JwtService);
    const ctx = {
      switchToHttp: () => ({ getRequest: () => ({ headers: {} }) }),
    } as unknown as ExecutionContext;

    await expect(guard.canActivate(ctx)).rejects.toThrow(UnauthorizedException);
  });

  it('JwtAuthGuard rejects a valid token whose session was revoked', async () => {
    const sessionModel = {
      findById: () => ({ select: () => Promise.resolve({ revoked: true, expiresAt: new Date(Date.now() + 60000) }) }),
    };
    const jwt = { verifyAsync: jest.fn().mockResolvedValue({ sub: 'u1', sessionId: 's1' }) } as unknown as JwtService;
    const guard = new JwtAuthGuard(jwt, sessionModel as never);
    const ctx = {
      switchToHttp: () => ({ getRequest: () => ({ headers: { authorization: 'Bearer abc' } }) }),
    } as unknown as ExecutionContext;
    await expect(guard.canActivate(ctx)).rejects.toMatchObject({ response: { code: 'SESSION_REVOKED' } });
  });

  it('RolesGuard enforces required roles', () => {
    const reflector = {
      getAllAndOverride: jest.fn().mockReturnValue([UserRole.ADMIN]),
    } as unknown as Reflector;
    const guard = new RolesGuard(reflector);

    const allowedCtx = {
      getHandler: jest.fn(),
      getClass: jest.fn(),
      switchToHttp: () => ({ getRequest: () => ({ user: { role: UserRole.ADMIN } }) }),
    } as unknown as ExecutionContext;

    const deniedCtx = {
      getHandler: jest.fn(),
      getClass: jest.fn(),
      switchToHttp: () => ({ getRequest: () => ({ user: { role: UserRole.FREE } }) }),
    } as unknown as ExecutionContext;

    expect(guard.canActivate(allowedCtx)).toBe(true);
    expect(guard.canActivate(deniedCtx)).toBe(false);
  });
});
