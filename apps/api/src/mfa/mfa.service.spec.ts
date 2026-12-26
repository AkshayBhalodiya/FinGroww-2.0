import { BadRequestException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { getModelToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import * as bcrypt from 'bcryptjs';
import mongoose, { Connection, Model } from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { User, UserSchema } from '../database/schemas/user.schema';
import { MfaService, hashRecoveryCode } from './mfa.service';
import { totpAt } from './totp';
import { decryptSecret } from './mfa-crypto';

jest.setTimeout(180_000);

const KEY = Buffer.alloc(32, 7).toString('base64');
const PASSWORD = 'Correct#Horse9';

describe('MfaService (Phase 3 Task 4, real Mongo)', () => {
  let mongod: MongoMemoryServer;
  let conn: Connection;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let userModel: Model<any>;
  let service: MfaService;
  let userId: string;

  beforeAll(async () => {
    mongod = await MongoMemoryServer.create();
    conn = await mongoose.createConnection(mongod.getUri()).asPromise();
    userModel = conn.model(User.name, UserSchema as never);
    await userModel.init();
    const moduleRef = await Test.createTestingModule({
      providers: [
        MfaService,
        { provide: getModelToken(User.name), useValue: userModel },
        { provide: ConfigService, useValue: { get: (k: string) => (k === 'MFA_ENCRYPTION_KEY' ? KEY : undefined) } },
      ],
    }).compile();
    service = moduleRef.get(MfaService);
  });

  afterAll(async () => {
    await conn?.close();
    await mongod?.stop();
  });

  beforeEach(async () => {
    await userModel.deleteMany({});
    const user = await userModel.create({
      email: 'trader@example.com',
      passwordHash: await bcrypt.hash(PASSWORD, 4),
      displayName: 'Trader',
    });
    userId = user._id.toString();
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const storedUser = async (): Promise<any> => userModel.findById(userId).lean();
  const currentCode = (secret: string, offsetSteps = 0) => totpAt(secret, Math.floor(Date.now() / 1000) + offsetSteps * 30);

  it('enrol then confirm enables MFA, returns 10 recovery codes, and stores only their hashes', async () => {
    const { otpauthUri, secretForManualEntry } = await service.enrol(userId);
    expect(otpauthUri).toContain(`secret=${secretForManualEntry}`);
    expect((await storedUser()).mfaEnabled).toBe(false);

    const { recoveryCodes } = await service.confirm(userId, currentCode(secretForManualEntry));
    expect(recoveryCodes).toHaveLength(10);

    const stored = await storedUser();
    expect(stored.mfaEnabled).toBe(true);
    expect(stored.mfaRecoveryCodeHashes).toHaveLength(10);
    expect(stored.mfaRecoveryCodeHashes).toContain(hashRecoveryCode(recoveryCodes[0]));
    expect(JSON.stringify(stored)).not.toContain(recoveryCodes[0]);
    expect(JSON.stringify(stored)).not.toContain(secretForManualEntry);
    expect(decryptSecret(stored.mfaSecretEncrypted, KEY)).toBe(secretForManualEntry);
  });

  it('a TOTP code cannot be used twice within its window (Review Focus 3)', async () => {
    const { secretForManualEntry } = await service.enrol(userId);
    await service.confirm(userId, currentCode(secretForManualEntry));

    // confirm() already used the current step, so the first login uses the next step's code.
    const code = currentCode(secretForManualEntry, 1);
    expect(await service.verifyLoginCode(await storedUser(), code)).toBe(true);
    expect(await service.verifyLoginCode(await storedUser(), code)).toBe(false);
  });

  it('a recovery code works once', async () => {
    const { secretForManualEntry } = await service.enrol(userId);
    const { recoveryCodes } = await service.confirm(userId, currentCode(secretForManualEntry));

    expect(await service.verifyLoginCode(await storedUser(), recoveryCodes[0])).toBe(true);
    expect(await service.verifyLoginCode(await storedUser(), recoveryCodes[0])).toBe(false);
  });

  it('disable needs the correct password', async () => {
    const { secretForManualEntry } = await service.enrol(userId);
    await service.confirm(userId, currentCode(secretForManualEntry));
    await expect(service.disable(userId, 'wrong-password', currentCode(secretForManualEntry, 1))).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect((await storedUser()).mfaEnabled).toBe(true);
  });

  it('refuses to re-enrol while MFA is enabled, so the secret cannot be swapped silently', async () => {
    const { secretForManualEntry } = await service.enrol(userId);
    await service.confirm(userId, currentCode(secretForManualEntry));
    await expect(service.enrol(userId)).rejects.toBeInstanceOf(BadRequestException);
    expect(decryptSecret((await storedUser()).mfaSecretEncrypted, KEY)).toBe(secretForManualEntry);
  });
});
