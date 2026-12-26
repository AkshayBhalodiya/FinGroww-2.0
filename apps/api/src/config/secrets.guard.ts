/** Secrets that must be real values in production (Phase 3 D1). Read from the environment only. */
export const REQUIRED_SECRET_VARS = ['JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET', 'PAYMENT_WEBHOOK_SECRET'] as const;

/**
 * Names of required secrets that are unset, empty, or a committed dev default (prefix `dev-`).
 * Returns [] outside production, where dev defaults are allowed.
 */
export function findInsecureSecrets(env: NodeJS.ProcessEnv): string[] {
  if (env.NODE_ENV !== 'production') return [];
  return REQUIRED_SECRET_VARS.filter((name) => {
    const value = env[name]?.trim();
    return !value || value.startsWith('dev-');
  });
}
