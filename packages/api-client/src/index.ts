import type { ReportCardRow,
  LiveOrderCheckDto,
  LiveStatusDto,
  LiveSafetySettingsDto,
  BrokerOrderDto,
  ActivityItemDto,
  PaperProposalDto,
  PaperWaitingDto,
  IndexDeskSettings,
  UpstoxStatusDto,
  LiveHoldingsDto,
  SentimentDto,
  ZthScanRowDto,
  ComeBackDeskSettings,
  PriceWaitMode,
  OptionMoversDto,
  OptionChartDto,
} from '@atp/types';
import {
  ApiErrorResponse,
  ApiSuccessResponse,
  ComeBackScanDto,
  LongTermPicksDto,
  LongTermRecordDto,
  ApplySetupRequest,
  ApplySetupResponse,
  AssistantConversationDto,
  AssistantMessageDto,
  AuthResponse,
  AuthSessionSummary,
  AuthTokens,
  AdvancedAlertRuleItem,
  AlertConditionType,
  OptionContractsResponse,
  AcademyCourseDto,
  HomeSummaryDto,
  IpoDto,
  QuarterlyResultDto,
  QuizAnswerResult,
  MfPortfolioDto,
  MutualFundDto,
  PortfolioRefreshResult,
  PresetScreenerDto,
  PresetScreenerRunDto,
  SetupItem as SetupItemDto,
  SetupPerformanceReportDto,
  StressScenarioDto,
  StressScenarioResultDto,
  AlertRuleItem,
  BacktestResultDto,
  BacktestTradeDto,
  BrokerCapabilityDto,
  BrokerConnectionDto,
  CandleInterval,
  CoachWeeklyReviewDto,
  DeveloperApiKeyDto,
  HealthStatus,
  InstrumentItem,
  InstrumentType,
  JournalEntryItem,
  JournalSummary,
  LogicalOperator,
  LoginRequest,
  MarketEventDto,
  MarketCandleDto,
  MarketIndexItem,
  MarketOverviewData,
  NewsArticleDto,
  NotificationItem,
  OptionChainSnapshotDto,
  OptionContractQuoteDto,
  OptionGreeks,
  OptionType,
  OrderPreviewRequest,
  OrderPreviewResponse,
  OrderEstimateDto,
  PaperAccountDto,
  PaperInstrument,
  PaperOrderDto,
  PaperLimitUseDto,
  PaperPerformanceDto,
  BriefingDto,
  StrategyLabDto,
  ChannelStatusDto,
  PaperPositionDto,
  PayoffLegInput,
  PortfolioDto,
  PortfolioHealthDto,
  PositionSizeRequest,
  PositionSizeResponse,
  RefreshTokenRequest,
  RegisterRequest,
  ReplaySessionDto,
  RiskRewardRequest,
  RiskRewardResponse,
  RiskSettings,
  ScannerCondition,
  ScannerDefinitionDto,
  ScannerRunDto,
  SetupCategory,
  SetupDirection,
  SetupItem,
  StrategyPayoffResponse,
  SubmitBrokerOrderRequest,
  SubscriptionPlanDto,
  TaxPnlReportDto,
  TradeItem,
  TradeMode,
  UserGoalDto,
  UserPreferencesDto,
  UserProfile,
  UserSubscriptionDto,
  VerifyOtpRequest,
  WatchlistDto,
} from '@atp/types';

export interface RejectionTotals {
  total: number;
  savedLoss: number;
  missedWinner: number;
  neutral: number;
  pending: number;
  noData: number;
  accuracyPercent: number | null;
  savedR: number;
  missedR: number;
  netR: number;
}

/** A setup the scanner refused, and what the candles after it did. */
export interface RejectionItem {
  symbol: string;
  service: 'DIRECTIONAL' | 'SWING' | 'POSITIONAL' | 'ZTH' | 'COMEBACK';
  gate: string;
  reason: string;
  direction: 'BUY' | 'SELL';
  entry: number;
  stop: number;
  target: number;
  at: string;
  verdict: 'SAVED_LOSS' | 'MISSED_WINNER' | 'NEUTRAL' | 'PENDING' | 'NO_DATA';
  r: number;
  exit: number | null;
  exitAt: string | null;
}

export class ApiClientError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly traceId: string;
  public readonly details?: unknown;

  constructor(err: ApiErrorResponse) {
    super(err.message);
    this.name = 'ApiClientError';
    this.statusCode = err.statusCode;
    this.code = err.code;
    this.traceId = err.traceId;
    this.details = err.details;
  }
}

export function createClientOrderId(): string {
  return `paper-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

export interface ApiClientConfig {
  baseUrl: string;
  getAccessToken?: () => Promise<string | null> | string | null;
  /** Called on a 401. Resolve true after saving a new access token to have the request sent once more. */
  onUnauthorized?: () => Promise<boolean>;
}

export class AtpApiClient {
  private readonly baseUrl: string;
  private readonly getAccessToken?: ApiClientConfig['getAccessToken'];
  private readonly onUnauthorized?: ApiClientConfig['onUnauthorized'];

  constructor(config: ApiClientConfig) {
    this.baseUrl = config.baseUrl.replace(/\/+$/, '');
    this.getAccessToken = config.getAccessToken;
    this.onUnauthorized = config.onUnauthorized;
  }

  private async request<T>(path: string, init: RequestInit = {}, retried = false): Promise<ApiSuccessResponse<T>> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(init.headers as Record<string, string> | undefined),
    };

    if (this.getAccessToken) {
      const token = await this.getAccessToken();
      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
      }
    }

    const response = await fetch(`${this.baseUrl}${path}`, { ...init, headers });
    const credentialRoute = /\/auth\/(login|register|refresh|verify-otp|forgot-password|reset-password)$/.test(path);
    if (response.status === 401 && !retried && !credentialRoute && this.onUnauthorized && (await this.onUnauthorized())) {
      return this.request<T>(path, init, true);
    }
    const json = (await response.json()) as ApiSuccessResponse<T> | ApiErrorResponse;
    if (!response.ok) {
      const errBody = json as ApiErrorResponse;
      throw new ApiClientError({
        statusCode: errBody.statusCode ?? response.status,
        code: errBody.code ?? 'HTTP_ERROR',
        message: errBody.message ?? response.statusText,
        details: errBody.details,
        traceId: errBody.traceId ?? 'unknown',
      });
    }

    return json as ApiSuccessResponse<T>;
  }

  health(): Promise<ApiSuccessResponse<HealthStatus>> { return this.request('/health'); }
  ready(): Promise<ApiSuccessResponse<HealthStatus>> { return this.request('/ready'); }

  register(payload: RegisterRequest): Promise<ApiSuccessResponse<{ message: string; userId: string }>> {
    return this.request('/api/v1/auth/register', { method: 'POST', body: JSON.stringify(payload) });
  }
  verifyOtp(payload: VerifyOtpRequest): Promise<ApiSuccessResponse<AuthResponse>> {
    return this.request('/api/v1/auth/verify-otp', { method: 'POST', body: JSON.stringify(payload) });
  }
  resendOtp(email: string): Promise<ApiSuccessResponse<{ message: string }>> {
    return this.request('/api/v1/auth/resend-otp', { method: 'POST', body: JSON.stringify({ email }) });
  }
  login(payload: LoginRequest): Promise<ApiSuccessResponse<AuthResponse>> {
    return this.request('/api/v1/auth/login', { method: 'POST', body: JSON.stringify(payload) });
  }
  refresh(payload: RefreshTokenRequest): Promise<ApiSuccessResponse<AuthTokens>> {
    return this.request('/api/v1/auth/refresh', { method: 'POST', body: JSON.stringify(payload) });
  }
  forgotPassword(email: string): Promise<ApiSuccessResponse<{ message: string }>> {
    return this.request('/api/v1/auth/forgot-password', { method: 'POST', body: JSON.stringify({ email }) });
  }
  resetPassword(payload: { email: string; code: string; newPassword: string }): Promise<ApiSuccessResponse<{ reset: boolean }>> {
    return this.request('/api/v1/auth/reset-password', { method: 'POST', body: JSON.stringify(payload) });
  }
  logoutAll(): Promise<ApiSuccessResponse<{ revokedSessions: number }>> {
    return this.request('/api/v1/auth/logout-all', { method: 'POST' });
  }
  getConsents(): Promise<ApiSuccessResponse<Record<string, { granted: boolean; version: string; at: string }>>> {
    return this.request('/api/v1/users/consents');
  }
  setConsent(key: string, granted: boolean): Promise<ApiSuccessResponse<Record<string, { granted: boolean; version: string; at: string }>>> {
    return this.request('/api/v1/users/consents', { method: 'PUT', body: JSON.stringify({ key, granted }) });
  }
  exportMyData(): Promise<ApiSuccessResponse<Record<string, unknown>>> { return this.request('/api/v1/users/me/export'); }
  requestAccountDeletion(password: string): Promise<ApiSuccessResponse<{ deletionRequestedAt: string }>> {
    return this.request('/api/v1/users/me/deletion-request', { method: 'POST', body: JSON.stringify({ password }) });
  }
  cancelAccountDeletion(): Promise<ApiSuccessResponse<{ cancelled: boolean }>> {
    return this.request('/api/v1/users/me/deletion-request', { method: 'DELETE' });
  }
  exportJournalCsv(): Promise<ApiSuccessResponse<{ filename: string; contentType: string; content: string }>> {
    return this.request('/api/v1/journal/export');
  }
  logout(payload: RefreshTokenRequest): Promise<ApiSuccessResponse<{ revoked: boolean }>> {
    return this.request('/api/v1/auth/logout', { method: 'POST', body: JSON.stringify(payload) });
  }
  sessions(): Promise<ApiSuccessResponse<AuthSessionSummary[]>> { return this.request('/api/v1/auth/sessions'); }
  revokeSession(id: string): Promise<ApiSuccessResponse<{ revoked: boolean }>> {
    return this.request(`/api/v1/auth/sessions/${encodeURIComponent(id)}`, { method: 'DELETE' });
  }
  loginHistory(): Promise<ApiSuccessResponse<Array<{ id: string; outcome: string; ipAddress?: string; userAgent?: string; createdAt: string }>>> {
    return this.request('/api/v1/auth/login-history');
  }

  enrolMfa(): Promise<ApiSuccessResponse<{ secret: string; otpauthUri: string }>> {
    return this.request('/mfa/enrol', { method: 'POST' });
  }
  confirmMfa(code: string): Promise<ApiSuccessResponse<{ enabled: boolean; recoveryCodes: string[] }>> {
    return this.request('/mfa/confirm', { method: 'POST', body: JSON.stringify({ code }) });
  }
  disableMfa(password: string, code: string): Promise<ApiSuccessResponse<{ disabled: boolean }>> {
    return this.request('/mfa/disable', { method: 'POST', body: JSON.stringify({ password, code }) });
  }
  regenerateMfaRecovery(code: string): Promise<ApiSuccessResponse<{ recoveryCodes: string[] }>> {
    return this.request('/mfa/recovery/regenerate', { method: 'POST', body: JSON.stringify({ code }) });
  }

  getMe(): Promise<ApiSuccessResponse<UserProfile>> { return this.request('/api/v1/users/me'); }
  updateMe(payload: Partial<Pick<UserProfile, 'displayName' | 'preferredLanguage' | 'timezone' | 'mobile' | 'jobTitle'>>): Promise<ApiSuccessResponse<UserProfile>> {
    return this.request('/api/v1/users/me', { method: 'PATCH', body: JSON.stringify(payload) });
  }
  getPreferences(): Promise<ApiSuccessResponse<UserPreferencesDto>> { return this.request('/api/v1/users/preferences'); }
  updatePreferences(payload: Partial<UserPreferencesDto>): Promise<ApiSuccessResponse<UserPreferencesDto>> {
    return this.request('/api/v1/users/preferences', { method: 'PATCH', body: JSON.stringify(payload) });
  }

  searchInstruments(q: string): Promise<ApiSuccessResponse<InstrumentItem[]>> {
    return this.request(`/api/v1/instruments/search?q=${encodeURIComponent(q)}`);
  }
  getQuote(symbol: string): Promise<ApiSuccessResponse<{ symbol: string; price: number; asOf: string; source: string; label: string }>> {
    return this.request(`/api/v1/instruments/quote?symbol=${encodeURIComponent(symbol)}`);
  }
  getInstrument(id: string): Promise<ApiSuccessResponse<InstrumentItem>> {
    return this.request(`/api/v1/instruments/${encodeURIComponent(id)}`);
  }
  getInstrumentCandles(
    id: string,
    interval: CandleInterval = CandleInterval.M15,
    range?: { from: string; to: string },
    forming = false,
  ): Promise<ApiSuccessResponse<{
    instrument: InstrumentItem;
    interval: CandleInterval;
    candles: MarketCandleDto[];
    freshness: string;
    label: 'DEVELOPMENT' | 'SIMULATED';
    source: string;
    from: string;
    to: string;
  }>> {
    const qs = new URLSearchParams({ interval });
    if (range) {
      qs.set('from', range.from);
      qs.set('to', range.to);
    }
    if (forming) qs.set('forming', 'true');
    return this.request(`/api/v1/instruments/${encodeURIComponent(id)}/candles?${qs.toString()}`);
  }
  getMarketOverview(): Promise<ApiSuccessResponse<MarketOverviewData>> { return this.request('/api/v1/market/overview'); }
  getMarketIndices(): Promise<ApiSuccessResponse<MarketIndexItem[]>> { return this.request('/api/v1/market/indices'); }

  listSetups(params?: { category?: SetupCategory; direction?: SetupDirection }): Promise<ApiSuccessResponse<SetupItem[]>> {
    const qs = new URLSearchParams();
    if (params?.category) qs.set('category', params.category);
    if (params?.direction) qs.set('direction', params.direction);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return this.request(`/api/v1/setups${suffix}`);
  }
  getSetup(id: string): Promise<ApiSuccessResponse<SetupItem>> { return this.request(`/api/v1/setups/${id}`); }
  getSetupExplanation(id: string): Promise<ApiSuccessResponse<{
    setupId: string;
    facts: string[];
    riskFlags: string[];
    dataAsOf: string;
    explanationStatus: 'READY';
    modelVersion: 'rule-based:v1';
  }>> { return this.request(`/api/v1/setups/${id}/explanation`); }
  applySetup(id: string, payload: ApplySetupRequest): Promise<ApiSuccessResponse<ApplySetupResponse>> {
    return this.request(`/api/v1/setups/${id}/apply`, { method: 'POST', body: JSON.stringify(payload) });
  }
  saveSetup(id: string): Promise<ApiSuccessResponse<{ saved: boolean }>> {
    return this.request(`/api/v1/setups/${id}/save`, { method: 'POST' });
  }
  dismissSetup(id: string): Promise<ApiSuccessResponse<{ dismissed: boolean }>> {
    return this.request(`/api/v1/setups/${id}/dismiss`, { method: 'POST' });
  }
  getMyTradeDesk(): Promise<ApiSuccessResponse<TradeItem[]>> { return this.request('/api/v1/my-trade-desk'); }

  getRiskSettings(): Promise<ApiSuccessResponse<RiskSettings>> { return this.request('/api/v1/risk/settings'); }
  updateRiskSettings(payload: Partial<RiskSettings>): Promise<ApiSuccessResponse<RiskSettings>> {
    return this.request('/api/v1/risk/settings', { method: 'PUT', body: JSON.stringify(payload) });
  }
  calculatePositionSize(payload: PositionSizeRequest): Promise<ApiSuccessResponse<PositionSizeResponse>> {
    return this.request('/api/v1/risk/position-size', { method: 'POST', body: JSON.stringify(payload) });
  }
  calculateRiskReward(payload: RiskRewardRequest): Promise<ApiSuccessResponse<RiskRewardResponse>> {
    return this.request('/api/v1/risk/reward', { method: 'POST', body: JSON.stringify(payload) });
  }

  listWatchlists(): Promise<ApiSuccessResponse<WatchlistDto[]>> { return this.request('/api/v1/watchlists'); }
  createWatchlist(name: string): Promise<ApiSuccessResponse<WatchlistDto>> {
    return this.request('/api/v1/watchlists', { method: 'POST', body: JSON.stringify({ name }) });
  }
  addWatchlistItem(watchlistId: string, payload: { symbol: string; exchange?: string; notes?: string }): Promise<ApiSuccessResponse<WatchlistDto>> {
    return this.request(`/api/v1/watchlists/${watchlistId}/items`, { method: 'POST', body: JSON.stringify(payload) });
  }
  removeWatchlistItem(watchlistId: string, itemId: string): Promise<ApiSuccessResponse<WatchlistDto>> {
    return this.request(`/api/v1/watchlists/${watchlistId}/items/${itemId}`, { method: 'DELETE' });
  }

  listTrades(): Promise<ApiSuccessResponse<TradeItem[]>> { return this.request('/api/v1/trades'); }
  createTrade(payload: {
    symbol: string;
    instrumentType: InstrumentType;
    direction: SetupDirection;
    mode: TradeMode;
    plannedEntry: number;
    stopLoss: number;
    targets: number[];
    quantity: number;
    notes?: string;
  }): Promise<ApiSuccessResponse<TradeItem>> {
    return this.request('/api/v1/trades', { method: 'POST', body: JSON.stringify(payload) });
  }
  closeTrade(id: string, payload: { exitPrice: number; exitReason?: string }): Promise<ApiSuccessResponse<TradeItem>> {
    return this.request(`/api/v1/trades/${id}/close`, { method: 'POST', body: JSON.stringify(payload) });
  }

  getPushPublicKey(): Promise<ApiSuccessResponse<{ publicKey: string | null }>> { return this.request('/api/v1/push/public-key'); }
  subscribePush(payload: { endpoint: string; keys: { p256dh: string; auth: string } }): Promise<ApiSuccessResponse<{ subscribed: boolean }>> {
    return this.request('/api/v1/push/subscriptions', { method: 'POST', body: JSON.stringify(payload) });
  }
  unsubscribePush(endpoint: string): Promise<ApiSuccessResponse<{ subscribed: boolean }>> {
    return this.request('/api/v1/push/subscriptions', { method: 'DELETE', body: JSON.stringify({ endpoint }) });
  }
  getSetupReportCard(): Promise<ApiSuccessResponse<ReportCardRow[]>> { return this.request('/api/v1/setups/report-card'); }
  listAlerts(): Promise<ApiSuccessResponse<AlertRuleItem[]>> { return this.request('/api/v1/alerts'); }
  createAlert(payload: { symbol: string; conditionType: AlertConditionType; targetValue: number }): Promise<ApiSuccessResponse<AlertRuleItem>> {
    return this.request('/api/v1/alerts', { method: 'POST', body: JSON.stringify(payload) });
  }
  listAdvancedAlerts(): Promise<ApiSuccessResponse<AdvancedAlertRuleItem[]>> { return this.request('/api/v1/alerts/advanced'); }
  createAdvancedAlert(payload: {
    symbol: string;
    logic: 'AND' | 'OR';
    conditions: Array<{ conditionType: 'PRICE_ABOVE' | 'PRICE_BELOW'; targetValue: number }>;
    cooldownMinutes?: number;
  }): Promise<ApiSuccessResponse<AdvancedAlertRuleItem>> {
    return this.request('/api/v1/alerts/advanced', { method: 'POST', body: JSON.stringify(payload) });
  }
  listSetupHistory(): Promise<ApiSuccessResponse<SetupItemDto[]>> { return this.request('/api/v1/setups/history'); }
  listSavedSetups(): Promise<ApiSuccessResponse<SetupItemDto[]>> { return this.request('/api/v1/setups/saved'); }
  getSetupPerformance(): Promise<ApiSuccessResponse<SetupPerformanceReportDto>> { return this.request('/api/v1/setups/performance'); }
  getRadarMonitor(): Promise<ApiSuccessResponse<{
    universeSize: number;
    activeSetups: number;
    accepted: number;
    rejected: number;
    gateBreakdown: Array<{ gate: string; count: number }>;
    recentAudit: Array<{ timestamp: string; signalKey: string | null; symbol: string; category: string; action: 'ACCEPTED' | 'UPDATED' | 'REJECTED'; reason: string }>;
    timestamp: string;
  }>> {
    return this.request('/api/v1/setups/radar-monitor');
  }
  getRejectionBacktrack(days = 30): Promise<ApiSuccessResponse<{
    days: number;
    summary: RejectionTotals;
    byService: Array<RejectionTotals & { name: string }>;
    byGate: Array<RejectionTotals & { name: string }>;
    byDay: Array<RejectionTotals & { name: string }>;
    items: RejectionItem[];
    timestamp: string;
  }>> {
    return this.request(`/api/v1/setups/rejection-backtrack?days=${days}`);
  }
  scanLiveSetups(): Promise<ApiSuccessResponse<{ scanned: number; candidatesFound?: number; rejectedLowProb?: number; found: number; buyCount: number; sellCount: number; swingCount?: number }>> {
    return this.request('/api/v1/setups/scan-live', { method: 'POST' });
  }
  scanZth(): Promise<ApiSuccessResponse<{
    evaluatedAt: string;
    windowOpen: boolean;
    windowLabel: string;
    indices: Array<{
      underlying: string;
      spot: number;
      vwap: number | null;
      pcr: number | null;
      maxPain: number | null;
      barTime: string;
      status: string;
      reason: string;
      candidate: {
        strike: number;
        optionType: OptionType;
        expiry: string;
        ltp: number;
        lotSize: number;
        sl: number;
        t1: number;
        t2: number;
        strategy: string;
      } | null;
      others: Array<{ module: 'TRAP' | 'GAMMA'; candidate: { strike: number; optionType: OptionType; expiry: string; ltp: number; lotSize: number; sl: number; t1: number; t2: number; strategy: string } }>;
    }>;
    scans: Array<{ symbol: string; status: 'READY' | 'REJECTED'; reason: string; barTime: string }>;
  }>> {
    return this.request('/api/v1/setups/zth/scan');
  }
  getZthHistory(): Promise<ApiSuccessResponse<ZthScanRowDto[]>> {
    return this.request('/api/v1/setups/zth/history');
  }
  getSentiment(): Promise<ApiSuccessResponse<SentimentDto>> {
    return this.request('/api/v1/sentiment');
  }
  getUpstoxHoldings(): Promise<ApiSuccessResponse<LiveHoldingsDto>> {
    return this.request('/api/v1/upstox/holdings');
  }

  getUpstoxStatus(): Promise<ApiSuccessResponse<UpstoxStatusDto>> {
    return this.request('/api/v1/upstox/status');
  }
  saveUpstoxKeys(body: { apiKey: string; apiSecret?: string; redirectUri: string }): Promise<ApiSuccessResponse<UpstoxStatusDto>> {
    return this.request('/api/v1/upstox/keys', { method: 'PUT', body: JSON.stringify(body) });
  }
  removeUpstoxKeys(): Promise<ApiSuccessResponse<UpstoxStatusDto>> {
    return this.request('/api/v1/upstox/keys', { method: 'DELETE' });
  }
  getUpstoxLoginUrl(): Promise<ApiSuccessResponse<{ url: string }>> {
    return this.request('/api/v1/upstox/login-url', { method: 'POST' });
  }
  connectUpstox(code: string, state: string): Promise<ApiSuccessResponse<UpstoxStatusDto>> {
    return this.request('/api/v1/upstox/connect', { method: 'POST', body: JSON.stringify({ code, state }) });
  }
  disconnectUpstox(): Promise<ApiSuccessResponse<UpstoxStatusDto>> {
    return this.request('/api/v1/upstox/connection', { method: 'DELETE' });
  }
  scanComeBack(): Promise<ApiSuccessResponse<ComeBackScanDto>> {
    return this.request('/api/v1/setups/comeback/scan');
  }
  getLongTermRecord(): Promise<ApiSuccessResponse<LongTermRecordDto[]>> {
    return this.request('/api/v1/scanners/long-term/record');
  }
  getLongTermPicks(): Promise<ApiSuccessResponse<LongTermPicksDto>> {
    return this.request('/api/v1/scanners/long-term');
  }
  getOptionUnderlyings(): Promise<ApiSuccessResponse<string[]>> { return this.request('/api/v1/options/underlyings'); }
  getOptionContracts(underlying: string, expiry?: string): Promise<ApiSuccessResponse<OptionContractsResponse>> {
    const q = new URLSearchParams({ underlying, ...(expiry ? { expiry } : {}) });
    return this.request(`/api/v1/options/contracts?${q.toString()}`);
  }
  listStressScenarios(portfolioId: string): Promise<ApiSuccessResponse<StressScenarioDto[]>> {
    return this.request(`/api/v1/portfolios/${portfolioId}/stress-scenarios`);
  }
  runStressTest(portfolioId: string, body: { scenarioCode?: string; marketShockPercent?: number }): Promise<ApiSuccessResponse<StressScenarioResultDto>> {
    return this.request(`/api/v1/portfolios/${portfolioId}/stress-test`, { method: 'POST', body: JSON.stringify(body) });
  }
  deleteAlert(id: string): Promise<ApiSuccessResponse<{ deleted: boolean }>> {
    return this.request(`/api/v1/alerts/${id}`, { method: 'DELETE' });
  }
  listNotifications(): Promise<ApiSuccessResponse<NotificationItem[]>> { return this.request('/api/v1/notifications'); }
  markNotificationRead(id: string): Promise<ApiSuccessResponse<NotificationItem>> {
    return this.request(`/api/v1/notifications/${id}/read`, { method: 'PATCH' });
  }

  listJournalEntries(): Promise<ApiSuccessResponse<JournalEntryItem[]>> { return this.request('/api/v1/journal'); }
  createJournalEntry(payload: {
    symbol: string;
    direction: SetupDirection;
    entryPrice: number;
    exitPrice?: number;
    quantity: number;
    charges?: number;
    strategyTag?: string;
    emotionTag?: string;
    mistakeTag?: string;
    notes?: string;
  }): Promise<ApiSuccessResponse<JournalEntryItem>> {
    return this.request('/api/v1/journal', { method: 'POST', body: JSON.stringify(payload) });
  }
  getJournalSummary(): Promise<ApiSuccessResponse<JournalSummary>> { return this.request('/api/v1/journal/summary'); }

  listScanners(): Promise<ApiSuccessResponse<ScannerDefinitionDto[]>> { return this.request('/api/v1/scanners'); }
  createScanner(payload: { name: string; universe?: string; operator: LogicalOperator; conditions: ScannerCondition[] }): Promise<ApiSuccessResponse<ScannerDefinitionDto>> {
    return this.request('/api/v1/scanners', { method: 'POST', body: JSON.stringify(payload) });
  }
  setScannerAlert(id: string, alertEnabled: boolean): Promise<ApiSuccessResponse<ScannerDefinitionDto>> {
    return this.request(`/api/v1/scanners/${id}`, { method: 'PATCH', body: JSON.stringify({ alertEnabled }) });
  }

  runScanner(id: string): Promise<ApiSuccessResponse<ScannerRunDto>> {
    return this.request(`/api/v1/scanners/${id}/run`, { method: 'POST' });
  }

  getOptionChart(contract: string, interval: string): Promise<ApiSuccessResponse<OptionChartDto | null>> {
    return this.request(`/api/v1/options/chart?${new URLSearchParams({ contract, interval })}`);
  }

  getOptionMovers(): Promise<ApiSuccessResponse<OptionMoversDto>> { return this.request('/api/v1/options/movers'); }
  getFutureMovers(): Promise<ApiSuccessResponse<OptionMoversDto>> { return this.request('/api/v1/options/future-movers'); }
  getOptionChain(underlying = 'NIFTY', expiry?: string, strikeCount?: number): Promise<ApiSuccessResponse<OptionChainSnapshotDto>> {
    const qs = new URLSearchParams({ underlying });
    if (expiry) qs.set('expiry', expiry);
    if (strikeCount) qs.set('strikeCount', String(strikeCount));
    return this.request(`/api/v1/options/chain?${qs.toString()}`);
  }
  getOptionQuote(
    symbol: string,
    strike: number,
    optionType: OptionType,
    expiry?: string,
  ): Promise<ApiSuccessResponse<OptionContractQuoteDto | null>> {
    const qs = new URLSearchParams({
      symbol,
      strike: String(strike),
      optionType,
    });
    if (expiry) qs.set('expiry', expiry);
    return this.request(`/api/v1/options/quote?${qs.toString()}`);
  }
  getOptionQuotesBatch(
    items: Array<{ symbol: string; strike: number; optionType: OptionType; expiry?: string }>,
  ): Promise<ApiSuccessResponse<Record<string, OptionContractQuoteDto>>> {
    const encoded = items
      .map((i) => `${i.symbol}:${i.strike}:${i.optionType}${i.expiry ? `:${i.expiry}` : ''}`)
      .join(',');
    return this.request(`/api/v1/options/quotes?items=${encodeURIComponent(encoded)}`);
  }
  calculateGreeks(params: { spot: number; strike: number; daysToExpiry: number; ivPercent: number; optionType: OptionType }): Promise<ApiSuccessResponse<OptionGreeks>> {
    const qs = new URLSearchParams({
      spot: String(params.spot),
      strike: String(params.strike),
      daysToExpiry: String(params.daysToExpiry),
      ivPercent: String(params.ivPercent),
      optionType: params.optionType,
    });
    return this.request(`/api/v1/options/greeks?${qs.toString()}`);
  }
  calculatePayoff(legs: PayoffLegInput[], spotCenter: number): Promise<ApiSuccessResponse<StrategyPayoffResponse>> {
    return this.request('/api/v1/options/payoff', { method: 'POST', body: JSON.stringify({ legs, spotCenter }) });
  }

  sendAssistantMessage(message: string, conversationId?: string): Promise<ApiSuccessResponse<{ conversationId: string; reply: AssistantMessageDto }>> {
    return this.request('/api/v1/assistant/messages', { method: 'POST', body: JSON.stringify({ message, conversationId }) });
  }
  listAssistantConversations(): Promise<ApiSuccessResponse<AssistantConversationDto[]>> { return this.request('/api/v1/assistant/conversations'); }

  listNews(params: { symbol?: string; category?: string; limit?: number } = {}): Promise<ApiSuccessResponse<NewsArticleDto[]>> {
    const q = new URLSearchParams();
    if (params.symbol) q.set('symbol', params.symbol);
    if (params.category) q.set('category', params.category);
    if (params.limit) q.set('limit', String(params.limit));
    const qs = q.toString();
    return this.request(`/api/v1/news${qs ? `?${qs}` : ''}`);
  }
  getHomeSummary(): Promise<ApiSuccessResponse<HomeSummaryDto>> {
    return this.request('/api/v1/home/summary');
  }
  listResults(status?: 'UPCOMING' | 'DECLARED'): Promise<ApiSuccessResponse<QuarterlyResultDto[]>> {
    return this.request(`/api/v1/results${status ? `?status=${status}` : ''}`);
  }
  listAcademyCourses(): Promise<ApiSuccessResponse<AcademyCourseDto[]>> {
    return this.request('/api/v1/academy/courses');
  }
  answerAcademyLesson(lessonId: string, answerIndex?: number): Promise<ApiSuccessResponse<QuizAnswerResult>> {
    return this.request(`/api/v1/academy/lessons/${encodeURIComponent(lessonId)}/complete`, { method: 'POST', body: JSON.stringify({ answerIndex }) });
  }
  listEvents(): Promise<ApiSuccessResponse<MarketEventDto[]>> { return this.request('/api/v1/events'); }

  listPortfolios(): Promise<ApiSuccessResponse<PortfolioDto[]>> { return this.request('/api/v1/portfolios'); }
  createPortfolio(name: string): Promise<ApiSuccessResponse<PortfolioDto>> {
    return this.request('/api/v1/portfolios', { method: 'POST', body: JSON.stringify({ name }) });
  }
  addHolding(portfolioId: string, payload: { symbol: string; sector: string; quantity: number; averageCost: number; currentPrice: number }): Promise<ApiSuccessResponse<PortfolioDto>> {
    return this.request(`/api/v1/portfolios/${portfolioId}/holdings`, { method: 'POST', body: JSON.stringify(payload) });
  }
  getPortfolioHealth(portfolioId: string): Promise<ApiSuccessResponse<PortfolioHealthDto>> {
    return this.request(`/api/v1/portfolios/${portfolioId}/health`);
  }

  listPlans(): Promise<ApiSuccessResponse<SubscriptionPlanDto[]>> { return this.request('/api/v1/subscriptions/plans'); }
  getMySubscription(): Promise<ApiSuccessResponse<UserSubscriptionDto>> { return this.request('/api/v1/subscriptions/me'); }
  createCheckout(planCode: 'PREMIUM' | 'PRO', billingPeriod: 'MONTHLY' | 'ANNUAL'): Promise<ApiSuccessResponse<{ checkoutId: string; status: string }>> {
    return this.request('/api/v1/subscriptions/checkout', { method: 'POST', body: JSON.stringify({ planCode, billingPeriod }) });
  }

  // Phase 3: Paper Trading, Replay, Backtesting, Coach
  /** Without an amount the server uses the user's saved starting cash. */
  createPaperAccount(name = 'Virtual Desk', initialBalance?: number): Promise<ApiSuccessResponse<PaperAccountDto>> {
    return this.request('/api/v1/paper/accounts', { method: 'POST', body: JSON.stringify({ name, initialBalance }) });
  }
  listPaperAccounts(): Promise<ApiSuccessResponse<PaperAccountDto[]>> {
    return this.request('/api/v1/paper/accounts');
  }
  renamePaperAccount(id: string, name: string): Promise<ApiSuccessResponse<PaperAccountDto>> { return this.request(`/api/v1/paper/accounts/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ name }) }); }
  addPaperFunds(id: string, amount: number): Promise<ApiSuccessResponse<PaperAccountDto>> { return this.request(`/api/v1/paper/accounts/${encodeURIComponent(id)}/funds`, { method: 'POST', body: JSON.stringify({ amount }) }); }
  getPaperAccount(id: string): Promise<ApiSuccessResponse<PaperAccountDto>> { return this.request(`/api/v1/paper/accounts/${id}`); }
  listPaperOrders(accountId?: string): Promise<ApiSuccessResponse<PaperOrderDto[]>> {
    const qs = accountId ? `?accountId=${encodeURIComponent(accountId)}` : '';
    return this.request(`/api/v1/paper/orders${qs}`);
  }
  submitPaperOrder(payload: {
    accountId: string;
    symbol: string;
    side: SetupDirection;
    orderType: 'MARKET' | 'LIMIT';
    quantity: number;
    requestedPrice: number;
    triggerPrice?: number;
    clientOrderId: string;
    stopLoss?: number;
    targetPrice?: number;
    trailingSl?: boolean;
    product?: 'NRML' | 'MIS';
    bookAt?: Array<{ price: number; pct: number }>;
    trailRule?: 'TARGETS' | 'COST' | 'NONE';
    trailPct?: number;
  }): Promise<ApiSuccessResponse<PaperOrderDto>> {
    return this.request('/api/v1/paper/orders', { method: 'POST', body: JSON.stringify(payload) });
  }
  amendPaperOrder(id: string, change: { quantity: number; requestedPrice: number; stopLoss?: number; targetPrice?: number }): Promise<ApiSuccessResponse<PaperOrderDto>> {
    return this.request(`/api/v1/paper/orders/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(change) });
  }

  fillPaperOrderNow(id: string): Promise<ApiSuccessResponse<PaperOrderDto>> {
    return this.request(`/api/v1/paper/orders/${encodeURIComponent(id)}/fill`, { method: 'POST' });
  }

  cancelPaperOrder(id: string): Promise<ApiSuccessResponse<PaperOrderDto>> {
    return this.request(`/api/v1/paper/orders/${encodeURIComponent(id)}/cancel`, { method: 'POST' });
  }
  getPaperMarketStatus(): Promise<ApiSuccessResponse<{ open: boolean; sessionLabel: string; reason: string; istDate: string; istTime: string }>> {
    return this.request('/api/v1/paper/market-status');
  }
  evaluatePaperExits(accountId: string): Promise<ApiSuccessResponse<{ checked: number; updatedStops: Array<{ symbol: string; oldSl: number; newSl: number; stage: string }>; closed: Array<{ symbol: string; reason: string; exitPrice: number }> }>> {
    return this.request(`/api/v1/paper/accounts/${encodeURIComponent(accountId)}/evaluate-exits`, { method: 'POST' });
  }
  runPaperAiAutoTrade(accountId: string, options?: { refreshScan?: boolean; maxEntriesPerCycle?: number }): Promise<ApiSuccessResponse<{
    scanned: number;
    exits: { checked: number; updatedStops: number; closed: number };
    entered: Array<{ symbol: string; quantity: number; fillPrice: number; stopLoss: number; targetPrice: number; score: number }>;
    skipped: Array<{ symbol: string; reason: string }>;
  }>> {
    return this.request(`/api/v1/paper/accounts/${encodeURIComponent(accountId)}/auto-trade`, {
      method: 'POST',
      body: JSON.stringify(options ?? {}),
    });
  }
  getPaperContracts(underlying: string): Promise<ApiSuccessResponse<{ underlying: string; spot: number; atmStrike: number; strikeStep: number; lotSize: number; optionExpiries: string[]; futureExpiries: string[] }>> {
    return this.request(`/api/v1/paper/contracts?underlying=${encodeURIComponent(underlying)}`);
  }
  estimatePaperOrder(order: { symbol: string; quantity: number; price: number; product?: 'NRML' | 'MIS' }): Promise<ApiSuccessResponse<OrderEstimateDto>> {
    const qs = new URLSearchParams({ symbol: order.symbol, quantity: String(order.quantity), price: String(order.price) });
    if (order.product) qs.set('product', order.product);
    return this.request(`/api/v1/paper/estimate?${qs.toString()}`);
  }
  getPaperQuote(symbol: string): Promise<ApiSuccessResponse<{ symbol: string; price: number; asOf: string; estimated: boolean; changePercent?: number }>> {
    return this.request(`/api/v1/paper/quote?symbol=${encodeURIComponent(symbol)}`);
  }
  setIndexDesk(accountId: string, settings: Partial<IndexDeskSettings>): Promise<ApiSuccessResponse<PaperAccountDto>> {
    return this.request(`/api/v1/paper/accounts/${encodeURIComponent(accountId)}/index-desk`, { method: 'PATCH', body: JSON.stringify(settings) });
  }

  setComeBackDesk(accountId: string, settings: Partial<ComeBackDeskSettings>): Promise<ApiSuccessResponse<PaperAccountDto>> {
    return this.request(`/api/v1/paper/accounts/${encodeURIComponent(accountId)}/comeback-desk`, { method: 'PATCH', body: JSON.stringify(settings) });
  }
  listPaperWaiting(accountId: string): Promise<ApiSuccessResponse<PaperWaitingDto[]>> {
    return this.request(`/api/v1/paper/accounts/${encodeURIComponent(accountId)}/waiting`);
  }
  cancelPaperWaiting(waitingId: string): Promise<ApiSuccessResponse<void>> {
    return this.request(`/api/v1/paper/waiting/${encodeURIComponent(waitingId)}`, { method: 'DELETE' });
  }
  setPaperAutoTrade(accountId: string, settings: { enabled?: boolean; approval?: boolean; priceWait?: PriceWaitMode; priceWaitBand?: number }): Promise<ApiSuccessResponse<PaperAccountDto>> {
    return this.request(`/api/v1/paper/accounts/${encodeURIComponent(accountId)}/auto-trade`, {
      method: 'PATCH',
      body: JSON.stringify(settings),
    });
  }
  getPaperLimitUse(accountId: string): Promise<ApiSuccessResponse<PaperLimitUseDto>> {
    return this.request(`/api/v1/paper/accounts/${accountId}/limit-use`);
  }

  listPaperProposals(accountId: string): Promise<ApiSuccessResponse<PaperProposalDto[]>> {
    return this.request(`/api/v1/paper/accounts/${encodeURIComponent(accountId)}/proposals`);
  }
  decidePaperProposal(proposalId: string, approve: boolean): Promise<ApiSuccessResponse<void>> {
    return this.request(`/api/v1/paper/proposals/${proposalId}`, { method: 'POST', body: JSON.stringify({ approve }) });
  }
  setPaperInstruments(accountId: string, instruments: PaperInstrument[], sizing?: 'BALANCE' | 'RISK'): Promise<ApiSuccessResponse<PaperAccountDto>> {
    return this.request(`/api/v1/paper/accounts/${encodeURIComponent(accountId)}/instruments`, {
      method: 'PATCH',
      body: JSON.stringify({ instruments, sizing }),
    });
  }
  listPaperPositions(accountId: string): Promise<ApiSuccessResponse<PaperPositionDto[]>> {
    return this.request(`/api/v1/paper/positions?accountId=${encodeURIComponent(accountId)}`);
  }
  deletePaperAccount(accountId: string): Promise<ApiSuccessResponse<void>> {
    return this.request(`/api/v1/paper/accounts/${accountId}`, { method: 'DELETE' });
  }
  setPaperLevels(accountId: string, symbol: string, stopLoss: number | null, targetPrice: number | null): Promise<ApiSuccessResponse<PaperOrderDto>> {
    return this.request(`/api/v1/paper/positions/${encodeURIComponent(symbol)}/levels`, {
      method: 'PATCH',
      body: JSON.stringify({ accountId, stopLoss, targetPrice }),
    });
  }
  closePaperPosition(accountId: string, symbol: string, idempotencyKey: string, exitReason?: string, quantity?: number): Promise<ApiSuccessResponse<PaperOrderDto>> {
    return this.request(`/api/v1/paper/positions/${encodeURIComponent(symbol)}/close`, {
      method: 'POST',
      body: JSON.stringify({ accountId, idempotencyKey, exitReason, quantity }),
    });
  }
  reconcilePaperAccount(id: string): Promise<ApiSuccessResponse<{ accountId: string; expectedCash: number; actualCash: number; balanced: boolean }>> {
    return this.request(`/api/v1/paper/accounts/${encodeURIComponent(id)}/reconcile`);
  }
  listPaperFills(accountId: string): Promise<ApiSuccessResponse<Array<{ id: string; orderId: string; cashDelta: number; charges: number; createdAt?: string }>>> {
    return this.request(`/api/v1/paper/fills?accountId=${encodeURIComponent(accountId)}`);
  }
  async getPaperPerformance(accountId: string): Promise<ApiSuccessResponse<PaperPerformanceDto>> {
    return this.request(`/api/v1/paper/accounts/${encodeURIComponent(accountId)}/performance`);
  }

  getStrategyLab(): Promise<ApiSuccessResponse<StrategyLabDto>> {
    return this.request('/api/v1/strategy-lab');
  }
  runStrategyLab(): Promise<ApiSuccessResponse<StrategyLabDto>> {
    return this.request('/api/v1/strategy-lab/run', { method: 'POST' });
  }

  getBriefing(): Promise<ApiSuccessResponse<BriefingDto>> {
    return this.request('/api/v1/briefing');
  }
  getChannelStatus(): Promise<ApiSuccessResponse<ChannelStatusDto>> {
    return this.request('/api/v1/messaging/status');
  }
  createTelegramLink(): Promise<ApiSuccessResponse<{ url: string; expiresInMinutes: number }>> {
    return this.request('/api/v1/messaging/telegram/link', { method: 'POST' });
  }
  sendTestAlert(): Promise<ApiSuccessResponse<ChannelStatusDto>> { return this.request('/api/v1/messaging/test', { method: 'POST' }); }
  unlinkTelegram(): Promise<ApiSuccessResponse<ChannelStatusDto>> {
    return this.request('/api/v1/messaging/telegram', { method: 'DELETE' });
  }
  addPushToken(token: string): Promise<ApiSuccessResponse<ChannelStatusDto>> {
    return this.request('/api/v1/messaging/push-token', { method: 'POST', body: JSON.stringify({ token }) });
  }
  removePushToken(token: string): Promise<ApiSuccessResponse<ChannelStatusDto>> {
    return this.request('/api/v1/messaging/push-token', { method: 'DELETE', body: JSON.stringify({ token }) });
  }
  setMorningBriefing(enabled: boolean): Promise<ApiSuccessResponse<ChannelStatusDto>> {
    return this.request('/api/v1/messaging/morning-briefing', { method: 'PATCH', body: JSON.stringify({ enabled }) });
  }

  async exportPaperTradesCsv(accountId: string): Promise<string> {
    const headers: Record<string, string> = {};
    if (this.getAccessToken) {
      const token = await this.getAccessToken();
      if (token) headers['Authorization'] = `Bearer ${token}`;
    }
    const response = await fetch(`${this.baseUrl}/api/v1/paper/export/trades.csv?accountId=${encodeURIComponent(accountId)}`, { headers });
    if (!response.ok) {
      throw new ApiClientError({
        statusCode: response.status,
        code: 'HTTP_ERROR',
        message: response.statusText || 'Failed to export CSV',
        traceId: 'unknown',
      });
    }
    return response.text();
  }

  createReplaySession(symbol = 'RELIANCE', timeframe = '15m'): Promise<ApiSuccessResponse<ReplaySessionDto>> {
    return this.request('/api/v1/replay/sessions', { method: 'POST', body: JSON.stringify({ symbol, timeframe }) });
  }
  controlReplay(id: string, action: 'PLAY' | 'PAUSE' | 'STEP' | 'SEEK', seekIndex?: number): Promise<ApiSuccessResponse<ReplaySessionDto>> {
    return this.request(`/api/v1/replay/sessions/${id}/control`, { method: 'POST', body: JSON.stringify({ action, seekIndex }) });
  }

  runBacktest(payload: { strategyName: string; symbol: string; timeframe?: string; transactionCostPerTrade?: number }): Promise<ApiSuccessResponse<BacktestResultDto>> {
    return this.request('/api/v1/backtests', { method: 'POST', body: JSON.stringify(payload) });
  }
  getBacktestTrades(id: string): Promise<ApiSuccessResponse<BacktestTradeDto[]>> {
    return this.request(`/api/v1/backtests/${id}/trades`);
  }

  getCoachWeeklyReview(): Promise<ApiSuccessResponse<CoachWeeklyReviewDto>> { return this.request('/api/v1/coach/weekly-review'); }
  createCoachGoal(title: string, targetMetric: string): Promise<ApiSuccessResponse<UserGoalDto>> {
    return this.request('/api/v1/coach/goals', { method: 'POST', body: JSON.stringify({ title, targetMetric }) });
  }
  getCoachInsights(): Promise<ApiSuccessResponse<{ goals: UserGoalDto[]; insights: string[]; disclaimer: string }>> {
    return this.request('/api/v1/coach/insights');
  }

  // Phase 4: Brokers, Orders, Tax Reports & Developer API Keys
  listActivity(): Promise<ApiSuccessResponse<ActivityItemDto[]>> { return this.request('/api/v1/activity'); }
  getLiveStatus(): Promise<ApiSuccessResponse<LiveStatusDto>> { return this.request('/api/v1/live/safety'); }
  updateLiveSafety(changes: Partial<LiveSafetySettingsDto>): Promise<ApiSuccessResponse<LiveStatusDto>> { return this.request('/api/v1/live/safety', { method: 'PUT', body: JSON.stringify(changes) }); }
  checkLiveOrder(order: { symbol: string; side: 'BUY' | 'SELL'; quantity: number; orderType: 'MARKET' | 'LIMIT' | 'STOP'; price?: number }): Promise<ApiSuccessResponse<LiveOrderCheckDto>> { return this.request('/api/v1/live/preview', { method: 'POST', body: JSON.stringify(order) }); }
  listLiveOrders(): Promise<ApiSuccessResponse<BrokerOrderDto[]>> { return this.request('/api/v1/broker-trades'); }
  cancelLiveOrder(id: string): Promise<ApiSuccessResponse<BrokerOrderDto>> { return this.request(`/api/v1/orders/${encodeURIComponent(id)}/cancel`, { method: 'POST' }); }
  listBrokers(): Promise<ApiSuccessResponse<BrokerCapabilityDto[]>> {
    return this.request('/api/v1/brokers');
  }
  connectBroker(broker: string, consentAccepted: boolean, scopes: string[]): Promise<ApiSuccessResponse<BrokerConnectionDto>> {
    return this.request(`/api/v1/brokers/${encodeURIComponent(broker)}/connect`, {
      method: 'POST',
      body: JSON.stringify({ consentAccepted, scopes }),
    });
  }
  listBrokerConnections(): Promise<ApiSuccessResponse<BrokerConnectionDto[]>> {
    return this.request('/api/v1/brokers/connections');
  }
  disconnectBroker(id: string): Promise<ApiSuccessResponse<{ revoked: boolean }>> {
    return this.request(`/api/v1/brokers/connections/${id}`, { method: 'DELETE' });
  }
  previewBrokerOrder(payload: OrderPreviewRequest): Promise<ApiSuccessResponse<OrderPreviewResponse>> {
    return this.request('/api/v1/orders/preview', { method: 'POST', body: JSON.stringify(payload) });
  }
  submitBrokerOrder(payload: SubmitBrokerOrderRequest): Promise<ApiSuccessResponse<BrokerOrderDto>> {
    return this.request('/api/v1/orders', { method: 'POST', body: JSON.stringify(payload) });
  }
  getTaxPnlReport(): Promise<ApiSuccessResponse<TaxPnlReportDto>> {
    return this.request('/api/v1/reports/tax-pnl');
  }
  listPresetScreeners(): Promise<ApiSuccessResponse<PresetScreenerDto[]>> {
    return this.request('/api/v1/scanners/presets');
  }
  runPresetScreener(id: string): Promise<ApiSuccessResponse<PresetScreenerRunDto>> {
    return this.request(`/api/v1/scanners/presets/${encodeURIComponent(id)}/run`);
  }
  refreshPortfolio(portfolioId: string): Promise<ApiSuccessResponse<PortfolioRefreshResult>> {
    return this.request(`/api/v1/portfolios/${portfolioId}/refresh`, { method: 'POST' });
  }
  listMutualFunds(): Promise<ApiSuccessResponse<MutualFundDto[]>> {
    return this.request('/api/v1/mutual-funds/catalog');
  }
  getMfPortfolio(): Promise<ApiSuccessResponse<MfPortfolioDto>> {
    return this.request('/api/v1/mutual-funds/portfolio');
  }
  addMfHolding(payload: { schemeCode: string; units: number; avgNav: number }): Promise<ApiSuccessResponse<MfPortfolioDto>> {
    return this.request('/api/v1/mutual-funds/holdings', { method: 'POST', body: JSON.stringify(payload) });
  }
  removeMfHolding(id: string): Promise<ApiSuccessResponse<MfPortfolioDto>> {
    return this.request(`/api/v1/mutual-funds/holdings/${id}`, { method: 'DELETE' });
  }
  listIpos(status?: string): Promise<ApiSuccessResponse<IpoDto[]>> {
    return this.request(`/api/v1/ipos${status ? `?status=${encodeURIComponent(status)}` : ''}`);
  }
  createApiKey(name: string, scopes: string[]): Promise<ApiSuccessResponse<{ key: string; record: DeveloperApiKeyDto }>> {
    return this.request('/api/v1/developer/api-keys', { method: 'POST', body: JSON.stringify({ name, scopes }) });
  }

  listSupportTickets(): Promise<ApiSuccessResponse<Array<{ id: string; subject: string; status: string; createdAt: string; updatedAt: string }>>> {
    return this.request('/api/v1/support/tickets');
  }
  createSupportTicket(subject: string, body: string): Promise<ApiSuccessResponse<{ id: string; subject: string; status: string; createdAt: string }>> {
    return this.request('/api/v1/support/tickets', { method: 'POST', body: JSON.stringify({ subject, body }) });
  }
  getSupportTicket(id: string): Promise<ApiSuccessResponse<{ id: string; subject: string; status: string; messages: Array<{ senderRole: string; body: string; createdAt: string }>; createdAt: string }>> {
    return this.request(`/api/v1/support/tickets/${encodeURIComponent(id)}`);
  }

  listFeatureFlags(): Promise<ApiSuccessResponse<Array<{ key: string; enabled: boolean }>>> {
    return this.request('/api/v1/feature-flags');
  }
  setFeatureFlag(key: string, enabled: boolean): Promise<ApiSuccessResponse<{ key: string; enabled: boolean }>> {
    return this.request(`/api/v1/admin/feature-flags/${encodeURIComponent(key)}`, {
      method: 'PUT',
      body: JSON.stringify({ enabled }),
    });
  }
  adminListSupportTickets(status?: string): Promise<ApiSuccessResponse<Array<{ id: string; subject: string; status: string; createdAt: string; updatedAt: string }>>> {
    const qs = status ? `?status=${encodeURIComponent(status)}` : '';
    return this.request(`/api/v1/admin/support/tickets${qs}`);
  }
  adminReplySupportTicket(id: string, body: string): Promise<ApiSuccessResponse<{ id: string; status: string }>> {
    return this.request(`/api/v1/admin/support/tickets/${encodeURIComponent(id)}/reply`, {
      method: 'POST',
      body: JSON.stringify({ body }),
    });
  }
  proposeApproval(action: 'ROLE_GRANT' | 'SUBSCRIPTION_GRANT', payload: Record<string, unknown>): Promise<ApiSuccessResponse<{ id: string; status: string }>> {
    return this.request('/admin/approvals', { method: 'POST', body: JSON.stringify({ action, payload }) });
  }
  approveRequest(id: string): Promise<ApiSuccessResponse<{ id: string; status: string }>> {
    return this.request(`/admin/approvals/${encodeURIComponent(id)}/approve`, { method: 'POST' });
  }
  rejectRequest(id: string, reason: string): Promise<ApiSuccessResponse<{ id: string; status: string }>> {
    return this.request(`/admin/approvals/${encodeURIComponent(id)}/reject`, { method: 'POST', body: JSON.stringify({ reason }) });
  }
}
