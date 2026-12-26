import { generateSecret, otpauthUri, totpAt, verifyTotp } from './totp';

// RFC 6238 SHA-1 test secret: ASCII "12345678901234567890" in base32.
const RFC_SECRET = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';

describe('TOTP (Phase 3 Task 3, D2)', () => {
  it('matches the RFC 6238 SHA-1 vector at T=59 (94287082 truncated to 6 digits)', () => {
    expect(totpAt(RFC_SECRET, 59)).toBe('287082');
  });

  it('accepts a code from the previous 30-second step', () => {
    const codeAt60 = totpAt(RFC_SECRET, 60); // step 2
    expect(verifyTotp(RFC_SECRET, codeAt60, 90, null)).toEqual({ ok: true, step: 2 }); // now is step 3
  });

  it('rejects a code two steps away', () => {
    const codeAt30 = totpAt(RFC_SECRET, 30); // step 1, two steps before step 3
    expect(verifyTotp(RFC_SECRET, codeAt30, 90, null)).toEqual({ ok: false });
  });

  it('rejects a code whose step was already used (replay, Review Focus 3)', () => {
    const now = 90;
    const code = totpAt(RFC_SECRET, now);
    const first = verifyTotp(RFC_SECRET, code, now, null);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(verifyTotp(RFC_SECRET, code, now, first.step)).toEqual({ ok: false });
  });

  it('generates a 20-byte base32 secret and an otpauth URI with SHA1, 6 digits, 30 s', () => {
    const secret = generateSecret();
    expect(secret).toMatch(/^[A-Z2-7]{32}$/);
    const uri = otpauthUri(secret, 'user@example.com', 'AI Trading');
    expect(uri.startsWith('otpauth://totp/')).toBe(true);
    expect(uri).toContain(`secret=${secret}`);
    expect(uri).toContain('algorithm=SHA1&digits=6&period=30');
  });
});
