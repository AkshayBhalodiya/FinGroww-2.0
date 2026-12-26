import { createCipheriv, createDecipheriv, randomBytes } from 'crypto';

/** AES-256-GCM for the TOTP secret at rest (Phase 3 D3). Key: 32 bytes, base64, from MFA_ENCRYPTION_KEY. */
function keyFrom(keyBase64: string): Buffer {
  const key = Buffer.from(keyBase64, 'base64');
  if (key.length !== 32) throw new Error('MFA encryption key must be 32 bytes (base64)');
  return key;
}

/** Output is `iv:tag:ciphertext`, each part base64. */
export function encryptSecret(plain: string, keyBase64: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', keyFrom(keyBase64), iv);
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return [iv, cipher.getAuthTag(), enc].map((b) => b.toString('base64')).join(':');
}

export function decryptSecret(payload: string, keyBase64: string): string {
  const [iv, tag, enc] = payload.split(':').map((part) => Buffer.from(part, 'base64'));
  const decipher = createDecipheriv('aes-256-gcm', keyFrom(keyBase64), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(enc), decipher.final()]).toString('utf8');
}
