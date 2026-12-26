export * from './trading';
export * from './phase2';
export * from './phase3';
export * from './phase4';

export enum UserRole {
  VISITOR = 'VISITOR',
  FREE = 'FREE',
  PREMIUM = 'PREMIUM',
  PRO = 'PRO',
  SUPPORT = 'SUPPORT',
  ANALYST = 'ANALYST',
  ADMIN = 'ADMIN',
  SUPER_ADMIN = 'SUPER_ADMIN',
}

export enum UserStatus {
  PENDING_VERIFICATION = 'PENDING_VERIFICATION',
  ACTIVE = 'ACTIVE',
  SUSPENDED = 'SUSPENDED',
}

export enum OtpChannel {
  EMAIL = 'EMAIL',
  SMS = 'SMS',
}

export enum OtpPurpose {
  REGISTER = 'REGISTER',
  LOGIN = 'LOGIN',
  RESET_PASSWORD = 'RESET_PASSWORD',
}

export interface ApiSuccessResponse<T, M = Record<string, unknown>> {
  data: T;
  meta?: M;
}

export interface ApiErrorResponse {
  statusCode: number;
  code: string;
  message: string;
  details?: unknown;
  traceId: string;
}

export interface UserProfile {
  id: string;
  email: string;
  mobile?: string;
  displayName: string;
  role: UserRole;
  status: UserStatus;
  preferredLanguage: string;
  timezone: string;
  emailVerified: boolean;
  mobileVerified: boolean;
  createdAt: string;
}

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  expiresIn: string;
}

export interface AuthResponse {
  user: UserProfile;
  tokens: AuthTokens;
}

export interface RegisterRequest {
  email: string;
  mobile?: string;
  password: string;
  displayName: string;
}

export interface VerifyOtpRequest {
  identifier: string;
  code: string;
  purpose: OtpPurpose;
}

export interface LoginRequest {
  email: string;
  password: string;
  deviceName?: string;
  mfaCode?: string;
}

export interface RefreshTokenRequest {
  refreshToken: string;
}

export interface AuthSessionSummary {
  id: string;
  deviceName: string;
  ipAddress?: string;
  userAgent?: string;
  lastUsedAt: string;
  expiresAt: string;
  createdAt: string;
}

export interface HealthStatus {
  status: 'ok' | 'degraded' | 'error';
  timestamp: string;
  service: string;
  dependencies?: {
    mongodb?: 'up' | 'down';
    redis?: 'up' | 'down';
  };
}

declare const URL: new (raw: string) => { protocol: string; hostname: string; toString(): string };

/** Returns the URL only if it is an https link to Telegram; anything else (empty, http, other hosts) yields null. */
export function safeTelegramUrl(raw: string | undefined | null): string | null {
  if (!raw) return null;
  try {
    const u = new URL(raw.trim());
    const hosts = ['t.me', 'telegram.me', 'telegram.dev'];
    return u.protocol === 'https:' && hosts.includes(u.hostname.toLowerCase()) ? u.toString() : null;
  } catch {
    return null;
  }
}
