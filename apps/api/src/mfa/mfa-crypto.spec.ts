import { randomBytes } from 'crypto';
import { decryptSecret, encryptSecret } from './mfa-crypto';

const key = randomBytes(32).toString('base64');

describe('MFA secret encryption (Phase 3 Task 3, D3)', () => {
  it('round-trips a secret', () => {
    expect(decryptSecret(encryptSecret('JBSWY3DPEHPK3PXP', key), key)).toBe('JBSWY3DPEHPK3PXP');
  });

  it('uses a random IV, so two encryptions of one secret differ', () => {
    expect(encryptSecret('same', key)).not.toBe(encryptSecret('same', key));
  });

  it('fails to decrypt with a different key', () => {
    const other = randomBytes(32).toString('base64');
    expect(() => decryptSecret(encryptSecret('secret', key), other)).toThrow();
  });

  it('rejects a key that is not 32 bytes', () => {
    expect(() => encryptSecret('secret', randomBytes(16).toString('base64'))).toThrow(/32 bytes/);
  });
});
