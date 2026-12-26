import { BadRequestException, Injectable, NotFoundException, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { createHash, randomBytes } from 'crypto';
import * as bcrypt from 'bcryptjs';
import { Model, Types } from 'mongoose';
import { User, UserDocument } from '../database/schemas/user.schema';
import { decryptSecret, encryptSecret } from './mfa-crypto';
import { generateSecret, otpauthUri, verifyTotp } from './totp';

const ISSUER = 'AI Trading';
const RECOVERY_CODE_COUNT = 10;

export function hashRecoveryCode(code: string): string {
  return createHash('sha256').update(code.trim().toUpperCase()).digest('hex');
}

/** TOTP enrolment, login codes, recovery codes (Phase 3 Task 4, D2 and D3). */
@Injectable()
export class MfaService {
  constructor(
    @InjectModel(User.name) private readonly userModel: Model<UserDocument>,
    private readonly config: ConfigService,
  ) {}

  private encryptionKey(): string {
    const key = this.config.get<string>('MFA_ENCRYPTION_KEY');
    if (!key) {
      throw new ServiceUnavailableException({ code: 'MFA_NOT_CONFIGURED', message: 'MFA encryption key is not configured' });
    }
    return key;
  }

  private async loadUser(userId: string): Promise<UserDocument> {
    const user = await this.userModel.findById(userId);
    if (!user) throw new NotFoundException({ code: 'USER_NOT_FOUND', message: 'User not found' });
    return user;
  }

  async enrol(userId: string): Promise<{ otpauthUri: string; secretForManualEntry: string }> {
    const user = await this.loadUser(userId);
    // Re-enrolling an enabled account would replace the secret without the old code: refuse.
    if (user.mfaEnabled) {
      throw new BadRequestException({ code: 'MFA_ALREADY_ENABLED', message: 'MFA is already enabled' });
    }
    const secret = generateSecret();
    await this.userModel.updateOne(
      { _id: user._id },
      { $set: { mfaSecretEncrypted: encryptSecret(secret, this.encryptionKey()) }, $unset: { mfaLastStep: 1 } },
    );
    return { otpauthUri: otpauthUri(secret, user.email, ISSUER), secretForManualEntry: secret };
  }

  async confirm(userId: string, code: string): Promise<{ recoveryCodes: string[] }> {
    const user = await this.loadUser(userId);
    if (!user.mfaSecretEncrypted) {
      throw new BadRequestException({ code: 'MFA_NOT_ENROLLED', message: 'Start MFA enrolment first' });
    }
    const secret = decryptSecret(user.mfaSecretEncrypted, this.encryptionKey());
    const result = verifyTotp(secret, code, Math.floor(Date.now() / 1000), user.mfaLastStep ?? null);
    if (!result.ok) {
      throw new UnauthorizedException({ code: 'INVALID_MFA_CODE', message: 'Invalid authenticator code' });
    }
    const recoveryCodes = this.newRecoveryCodes();
    await this.userModel.updateOne(
      { _id: user._id },
      {
        $set: {
          mfaEnabled: true,
          mfaLastStep: result.step,
          mfaRecoveryCodeHashes: recoveryCodes.map(hashRecoveryCode),
        },
      },
    );
    return { recoveryCodes };
  }

  /**
   * Accepts a TOTP code (claiming its step atomically so it cannot be replayed) or an unused recovery
   * code (removed on use). Used at login and for step-up actions.
   */
  async verifyLoginCode(user: UserDocument, code: string): Promise<boolean> {
    if (/^\d{6}$/.test(code) && (await this.checkTotp(user, code))) return true;
    return this.consumeRecoveryCode(user._id, code);
  }

  async disable(userId: string, password: string, code: string): Promise<{ disabled: true }> {
    const user = await this.loadUser(userId);
    if (!(await bcrypt.compare(password, user.passwordHash))) {
      throw new UnauthorizedException({ code: 'INVALID_CREDENTIALS', message: 'Invalid password' });
    }
    if (!(await this.verifyLoginCode(user, code))) {
      throw new UnauthorizedException({ code: 'INVALID_MFA_CODE', message: 'Invalid authenticator or recovery code' });
    }
    await this.userModel.updateOne(
      { _id: user._id },
      {
        $set: { mfaEnabled: false, mfaRecoveryCodeHashes: [] },
        $unset: { mfaSecretEncrypted: 1, mfaLastStep: 1 },
      },
    );
    return { disabled: true };
  }

  async regenerateRecoveryCodes(userId: string, code: string): Promise<{ recoveryCodes: string[] }> {
    const user = await this.loadUser(userId);
    if (!user.mfaEnabled || !(await this.checkTotp(user, code))) {
      throw new UnauthorizedException({ code: 'INVALID_MFA_CODE', message: 'Invalid authenticator code' });
    }
    const recoveryCodes = this.newRecoveryCodes();
    await this.userModel.updateOne({ _id: user._id }, { $set: { mfaRecoveryCodeHashes: recoveryCodes.map(hashRecoveryCode) } });
    return { recoveryCodes };
  }

  /** Verifies a TOTP code and claims its step in one conditional update: a step already used is a replay. */
  private async checkTotp(user: UserDocument, code: string): Promise<boolean> {
    if (!user.mfaSecretEncrypted) return false;
    const secret = decryptSecret(user.mfaSecretEncrypted, this.encryptionKey());
    const result = verifyTotp(secret, code, Math.floor(Date.now() / 1000), user.mfaLastStep ?? null);
    if (!result.ok) return false;
    const claimed = await this.userModel.findOneAndUpdate(
      {
        _id: user._id,
        $or: [{ mfaLastStep: { $exists: false } }, { mfaLastStep: null }, { mfaLastStep: { $lt: result.step } }],
      },
      { $set: { mfaLastStep: result.step } },
    );
    return claimed !== null;
  }

  private async consumeRecoveryCode(userId: Types.ObjectId, code: string): Promise<boolean> {
    const hash = hashRecoveryCode(code);
    const used = await this.userModel.findOneAndUpdate(
      { _id: userId, mfaRecoveryCodeHashes: hash },
      { $pull: { mfaRecoveryCodeHashes: hash } },
    );
    return used !== null;
  }

  private newRecoveryCodes(): string[] {
    return Array.from({ length: RECOVERY_CODE_COUNT }, () => randomBytes(5).toString('hex').toUpperCase());
  }
}
