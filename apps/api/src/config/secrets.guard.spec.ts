import { findInsecureSecrets } from './secrets.guard';

const strong = 'x9Qv2mLp7Rt4Ks8Wd1Zn6Hb3Yc5Ua0Ej';

describe('findInsecureSecrets (Phase 3 Task 1, D1)', () => {
  it('reports a missing JWT access secret in production', () => {
    const env = { NODE_ENV: 'production', JWT_REFRESH_SECRET: strong, PAYMENT_WEBHOOK_SECRET: strong };
    expect(findInsecureSecrets(env)).toEqual(['JWT_ACCESS_SECRET']);
  });

  it('reports a dev default JWT access secret in production', () => {
    const env = {
      NODE_ENV: 'production',
      JWT_ACCESS_SECRET: 'dev-access-secret-change-in-production-32ch',
      JWT_REFRESH_SECRET: strong,
      PAYMENT_WEBHOOK_SECRET: strong,
    };
    expect(findInsecureSecrets(env)).toEqual(['JWT_ACCESS_SECRET']);
  });

  it('reports an unset payment webhook secret in production', () => {
    const env = { NODE_ENV: 'production', JWT_ACCESS_SECRET: strong, JWT_REFRESH_SECRET: strong };
    expect(findInsecureSecrets(env)).toEqual(['PAYMENT_WEBHOOK_SECRET']);
  });

  it('returns an empty list when all three secrets are strong in production', () => {
    const env = {
      NODE_ENV: 'production',
      JWT_ACCESS_SECRET: strong,
      JWT_REFRESH_SECRET: strong,
      PAYMENT_WEBHOOK_SECRET: strong,
    };
    expect(findInsecureSecrets(env)).toEqual([]);
  });

  it('returns an empty list outside production, even with no secrets set', () => {
    expect(findInsecureSecrets({ NODE_ENV: 'development' })).toEqual([]);
  });
});
