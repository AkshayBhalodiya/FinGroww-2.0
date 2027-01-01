export * from './trading';
export * from './phase2';
export * from './phase3';
export * from './phase4';
export * from './paper-view';
export * from './setup-record';
export * from './day-summary';
export * from './holdings-csv';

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
  jobTitle?: string;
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

export interface PaperPerformanceSummaryDto {
  trades: number;
  wins: number;
  losses: number;
  winRate: number;
  netPnl: number;
  avgWin: number;
  avgLoss: number;
  /** null when there is no losing trade yet. */
  profitFactor: number | null;
  expectancy: number;
  charges: number;
}

export interface PaperPerformanceGroupDto extends PaperPerformanceSummaryDto {
  key: string;
}

/** One exit of a paper position, with its share of the entry that it closed. */
export interface PaperClosedTradeDto {
  symbol: string;
  instrument: string;
  origin: string;
  strategy: string;
  exit: string;
  quantity: number;
  entryPrice: number;
  exitPrice: number;
  /** Cash the closed quantity tied up: margin for a future, full cost otherwise. */
  invested: number;
  charges: number;
  grossPnl: number;
  netPnl: number;
  openedAt: string;
  closedAt: string;
  /** Protection set on the last buy of the position this sell reduced. */
  stopLoss?: number;
  targetPrice?: number;
  /** Net result over the money the stops given at entry put at risk; absent without such a stop. */
  rMultiple?: number;
}

export interface PaperPerformanceDto {
  /** Closed trades, oldest first. */
  trades: PaperClosedTradeDto[];
  label: 'SIMULATED';
  overall: PaperPerformanceSummaryDto;
  maxDrawdown: number;
  maxDrawdownPercent: number;
  equityCurve: Array<{ at: string; netPnl: number }>;
  byStrategy: PaperPerformanceGroupDto[];
  byOrigin: PaperPerformanceGroupDto[];
  byInstrument: PaperPerformanceGroupDto[];
  byExit: PaperPerformanceGroupDto[];
}
export * from './indicators';
export * from './chart-drawings';

export interface BriefingDto {
  date: string;
  mood: string;
  moodReason: string;
  setups: Array<{ symbol: string; direction: string; score: number; entryMin: number; entryMax: number; stopLoss: number }>;
  positions: Array<{ symbol: string; quantity: number; averagePrice: number }>;
  activeAlerts: number;
}

export interface ChannelStatusDto {
  telegramAvailable: boolean;
  telegramLinked: boolean;
  pushDevices: number;
  morningBriefing: boolean;
}
export * from './strategies';
export * from './contract-search';
export * from './contract-stats';
export * from './tips';
export * from './comeback';
export * from './long-term';
