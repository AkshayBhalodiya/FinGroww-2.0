import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { getModelToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import mongoose, { Connection, Model } from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { UserRole } from '@atp/types';
import { FeatureFlag, FeatureFlagSchema } from '../database/schemas/feature-flag.schema';
import { AuditService } from '../audit/audit.service';
import { FeatureFlagsService } from './feature-flags.service';
import { FeatureFlagGuard, RequireFlag } from './feature-flags.guard';

jest.setTimeout(180_000);

class Routes {
  @RequireFlag('trading.v2')
  guarded(): void {
    return undefined;
  }
}

describe('feature flags (Phase 3 Task 7, D6)', () => {
  let mongod: MongoMemoryServer;
  let conn: Connection;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let flagModel: Model<any>;
  let service: FeatureFlagsService;
  const audit = { record: jest.fn() };

  beforeAll(async () => {
    mongod = await MongoMemoryServer.create();
    conn = await mongoose.createConnection(mongod.getUri()).asPromise();
    flagModel = conn.model(FeatureFlag.name, FeatureFlagSchema as never);
    await flagModel.init();
    const moduleRef = await Test.createTestingModule({
      providers: [
        FeatureFlagsService,
        { provide: getModelToken(FeatureFlag.name), useValue: flagModel },
        { provide: AuditService, useValue: audit },
      ],
    }).compile();
    service = moduleRef.get(FeatureFlagsService);
  });

  afterAll(async () => {
    await conn?.close();
    await mongod?.stop();
  });

  beforeEach(async () => {
    jest.clearAllMocks();
    await flagModel.deleteMany({});
    service.clearCache();
  });

  it('treats a missing flag as off (safe default)', async () => {
    expect(await service.isEnabled('trading.v2', UserRole.PRO)).toBe(false);
  });

  it('an enabled flag with no role list is on for every role', async () => {
    await flagModel.create({ key: 'trading.v2', enabled: true, allowRoles: [] });
    expect(await service.isEnabled('trading.v2', UserRole.FREE)).toBe(true);
    expect(await service.isEnabled('trading.v2', UserRole.PRO)).toBe(true);
  });

  it('an enabled flag with a role list is on only for those roles', async () => {
    await flagModel.create({ key: 'trading.v2', enabled: true, allowRoles: [UserRole.PRO] });
    expect(await service.isEnabled('trading.v2', UserRole.PRO)).toBe(true);
    expect(await service.isEnabled('trading.v2', UserRole.FREE)).toBe(false);
  });

  it('a route guarded by a flag returns FEATURE_DISABLED (403) when the flag is off', async () => {
    const guard = new FeatureFlagGuard(new Reflector(), service);
    const ctx = {
      getHandler: () => Routes.prototype.guarded,
      getClass: () => Routes,
      switchToHttp: () => ({ getRequest: () => ({ user: { role: UserRole.PRO } }) }),
    } as unknown as ExecutionContext;

    await expect(guard.canActivate(ctx)).rejects.toMatchObject({ response: { code: 'FEATURE_DISABLED' } });
    await expect(guard.canActivate(ctx)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('the public list shows key and enabled only, never allowRoles', async () => {
    await flagModel.create({ key: 'trading.v2', enabled: true, allowRoles: [UserRole.PRO] });
    const list = await service.listPublic();
    expect(list).toEqual([{ key: 'trading.v2', enabled: true }]);
    expect(JSON.stringify(list)).not.toContain('allowRoles');
  });

  it('setting a flag writes an audit record and takes effect at once', async () => {
    await flagModel.create({ key: 'trading.v2', enabled: false, allowRoles: [] });
    expect(await service.isEnabled('trading.v2', UserRole.FREE)).toBe(false);

    await service.setFlag({ sub: 'sa', email: 'x', role: UserRole.SUPER_ADMIN, sessionId: 's' } as never, 'trading.v2', true, []);

    expect(await service.isEnabled('trading.v2', UserRole.FREE)).toBe(true);
    expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'FEATURE_FLAG_UPDATED' }));
  });
});
