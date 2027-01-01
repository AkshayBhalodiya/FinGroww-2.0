import { ConflictException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { UserPreferencesDto, UserProfile } from '@atp/types';
import { User, UserDocument } from '../database/schemas/user.schema';
import { Trade, TradeDocument } from '../database/schemas/trade.schema';
import { JournalEntry, JournalEntryDocument } from '../database/schemas/journal-entry.schema';
import { AlertRule, AlertRuleDocument } from '../database/schemas/alert-rule.schema';
import { Watchlist, WatchlistDocument } from '../database/schemas/watchlist.schema';
import { RiskProfile, RiskProfileDocument } from '../database/schemas/risk-profile.schema';
import { Portfolio, PortfolioDocument } from '../database/schemas/portfolio.schema';
import { AuthSession, AuthSessionDocument } from '../database/schemas/auth-session.schema';
import { AuthService } from '../auth/auth.service';
import { AuditService } from '../audit/audit.service';
import { UserPreference, UserPreferenceDocument } from '../database/schemas/user-preference.schema';

@Injectable()
export class UsersService {
  constructor(
    @InjectModel(User.name) private readonly userModel: Model<UserDocument>,
    @InjectModel(UserPreference.name) private readonly prefModel: Model<UserPreferenceDocument>,
    @InjectModel(Trade.name) private readonly tradeModel: Model<TradeDocument>,
    @InjectModel(JournalEntry.name) private readonly journalModel: Model<JournalEntryDocument>,
    @InjectModel(AlertRule.name) private readonly alertModel: Model<AlertRuleDocument>,
    @InjectModel(Watchlist.name) private readonly watchlistModel: Model<WatchlistDocument>,
    @InjectModel(RiskProfile.name) private readonly riskModel: Model<RiskProfileDocument>,
    @InjectModel(Portfolio.name) private readonly portfolioModel: Model<PortfolioDocument>,
    @InjectModel(AuthSession.name) private readonly sessionModel: Model<AuthSessionDocument>,
    private readonly authService: AuthService,
    private readonly auditService: AuditService,
  ) {}

  async getMe(userId: string): Promise<UserProfile> {
    const user = await this.userModel.findById(userId);
    if (!user) {
      throw new NotFoundException({ code: 'USER_NOT_FOUND', message: 'User not found' });
    }
    return {
      id: user._id.toString(),
      email: user.email,
      mobile: user.mobile,
      displayName: user.displayName,
      jobTitle: user.jobTitle,
      role: user.role,
      status: user.status,
      preferredLanguage: user.preferredLanguage,
      timezone: user.timezone,
      emailVerified: user.emailVerified,
      mobileVerified: user.mobileVerified,
      createdAt: (user as unknown as { createdAt: Date }).createdAt?.toISOString() ?? new Date().toISOString(),
    };
  }

  async updateMe(
    userId: string,
    updates: { displayName?: string; preferredLanguage?: string; timezone?: string; mobile?: string; jobTitle?: string },
  ): Promise<UserProfile> {
    const { mobile, jobTitle, ...rest } = updates;
    const $set: Record<string, unknown> = { ...rest };
    const $unset: Record<string, 1> = {};
    if (jobTitle !== undefined) $set.jobTitle = jobTitle.trim();
    // A new number has not been checked. No number is stored as no field, which the unique index skips.
    if (mobile !== undefined && mobile !== ((await this.userModel.findById(userId))?.mobile ?? '')) {
      if (mobile) $set.mobile = mobile;
      else $unset.mobile = 1;
      $set.mobileVerified = false;
    }
    const user = await this.userModel
      .findByIdAndUpdate(userId, { $set, ...(Object.keys($unset).length ? { $unset } : {}) }, { new: true })
      .catch((err: { code?: number }) => {
        if (err.code === 11000) throw new ConflictException({ code: 'MOBILE_TAKEN', message: 'Another account already uses this phone number' });
        throw err;
      });
    if (!user) {
      throw new NotFoundException({ code: 'USER_NOT_FOUND', message: 'User not found' });
    }
    return this.getMe(userId);
  }

  async getPreferences(userId: string): Promise<UserPreferencesDto> {
    const uid = new Types.ObjectId(userId);
    let pref = await this.prefModel.findOne({ userId: uid });
    if (!pref) {
      pref = await this.prefModel.create({ userId: uid });
    }
    return {
      tradingStyle: pref.tradingStyle,
      preferredInstruments: pref.preferredInstruments,
      preferredIndices: pref.preferredIndices,
      experienceLevel: pref.experienceLevel,
      notificationsEnabled: pref.notificationsEnabled,
      defaultProduct: pref.defaultProduct,
      confirmBeforeOrder: pref.confirmBeforeOrder,
      soundEnabled: pref.soundEnabled,
      afterHoursOrders: pref.afterHoursOrders,
      closeOnShortfall: pref.closeOnShortfall,
      mutedAlerts: pref.mutedAlerts,
      brokeragePerOrder: pref.brokeragePerOrder,
      chargesModel: pref.chargesModel,
      slippagePct: pref.slippagePct,
      optionSlippagePct: pref.optionSlippagePct,
      dpCharge: pref.dpCharge,
      volumeSharePct: pref.volumeSharePct,
      intradayBrokerage: pref.intradayBrokerage,
      deliveryBrokeragePct: pref.deliveryBrokeragePct,
      intradayBrokeragePct: pref.intradayBrokeragePct,
      startingCash: pref.startingCash,
      maxOrderValue: pref.maxOrderValue,
      futureMarginPct: pref.futureMarginPct,
      intradaySquareOff: pref.intradaySquareOff,
      quietHoursStart: pref.quietHoursStart,
      quietHoursEnd: pref.quietHoursEnd,
    };
  }

  async updatePreferences(userId: string, updates: Partial<UserPreferencesDto>): Promise<UserPreferencesDto> {
    const uid = new Types.ObjectId(userId);
    const pref = await this.prefModel.findOneAndUpdate(
      { userId: uid },
      { $set: updates },
      { new: true, upsert: true },
    );
    return {
      tradingStyle: pref.tradingStyle,
      preferredInstruments: pref.preferredInstruments,
      preferredIndices: pref.preferredIndices,
      experienceLevel: pref.experienceLevel,
      notificationsEnabled: pref.notificationsEnabled,
      defaultProduct: pref.defaultProduct,
      confirmBeforeOrder: pref.confirmBeforeOrder,
      soundEnabled: pref.soundEnabled,
      afterHoursOrders: pref.afterHoursOrders,
      closeOnShortfall: pref.closeOnShortfall,
      mutedAlerts: pref.mutedAlerts,
      brokeragePerOrder: pref.brokeragePerOrder,
      chargesModel: pref.chargesModel,
      slippagePct: pref.slippagePct,
      optionSlippagePct: pref.optionSlippagePct,
      dpCharge: pref.dpCharge,
      volumeSharePct: pref.volumeSharePct,
      intradayBrokerage: pref.intradayBrokerage,
      deliveryBrokeragePct: pref.deliveryBrokeragePct,
      intradayBrokeragePct: pref.intradayBrokeragePct,
      startingCash: pref.startingCash,
      maxOrderValue: pref.maxOrderValue,
      futureMarginPct: pref.futureMarginPct,
      intradaySquareOff: pref.intradaySquareOff,
      quietHoursStart: pref.quietHoursStart,
      quietHoursEnd: pref.quietHoursEnd,
    };
  }

  static readonly CONSENT_VERSION = '2026-12-23';
  static readonly CONSENT_KEYS = ['terms', 'privacy', 'marketData', 'notifications', 'brokerConnection'] as const;

  async getConsents(userId: string): Promise<Record<string, { granted: boolean; version: string; at: string }>> {
    const uid = new Types.ObjectId(userId);
    const pref = (await this.prefModel.findOne({ userId: uid })) ?? (await this.prefModel.create({ userId: uid }));
    return pref.consents ?? {};
  }

  async setConsent(
    userId: string,
    key: string,
    granted: boolean,
  ): Promise<Record<string, { granted: boolean; version: string; at: string }>> {
    const uid = new Types.ObjectId(userId);
    const entry = { granted, version: UsersService.CONSENT_VERSION, at: new Date().toISOString() };
    const pref = await this.prefModel.findOneAndUpdate(
      { userId: uid },
      { $set: { [`consents.${key}`]: entry } },
      { new: true, upsert: true },
    );
    await this.auditService.record({
      actorId: userId,
      action: granted ? 'CONSENT_GRANTED' : 'CONSENT_WITHDRAWN',
      targetType: 'Consent',
      targetId: key,
      metadata: { version: entry.version },
    });
    return pref.consents;
  }

  /** Machine-readable copy of the user's own data (no password hash, no token hashes). */
  async exportData(userId: string): Promise<Record<string, unknown>> {
    const uid = new Types.ObjectId(userId);
    const [profile, preferences, trades, journal, alerts, watchlists, risk, portfolios, sessions] = await Promise.all([
      this.getMe(userId),
      this.getPreferences(userId),
      this.tradeModel.find({ userId: uid }).lean(),
      this.journalModel.find({ userId: uid }).lean(),
      this.alertModel.find({ userId: uid }).lean(),
      this.watchlistModel.find({ userId: uid }).lean(),
      this.riskModel.findOne({ userId: uid }).lean(),
      this.portfolioModel.find({ userId: uid }).lean(),
      this.sessionModel.find({ userId: uid }).select('deviceName ipAddress userAgent lastUsedAt createdAt revoked').lean(),
    ]);
    await this.auditService.record({ actorId: userId, action: 'USER_DATA_EXPORTED', targetType: 'User', targetId: userId });
    return {
      exportedAt: new Date().toISOString(),
      profile,
      preferences,
      consents: await this.getConsents(userId),
      riskProfile: risk,
      trades,
      journalEntries: journal,
      alerts,
      watchlists,
      portfolios,
      sessions,
    };
  }

  async requestDeletion(userId: string, password: string): Promise<{ deletionRequestedAt: string }> {
    const user = await this.userModel.findById(userId);
    if (!user) throw new NotFoundException({ code: 'USER_NOT_FOUND', message: 'User not found' });
    if (!(await this.authService.verifyPassword(password, user.passwordHash))) {
      throw new UnauthorizedException({ code: 'INVALID_CREDENTIALS', message: 'Password confirmation failed' });
    }
    user.deletionRequestedAt = new Date();
    await user.save();
    await this.auditService.record({ actorId: userId, action: 'USER_DELETION_REQUESTED', targetType: 'User', targetId: userId });
    return { deletionRequestedAt: user.deletionRequestedAt.toISOString() };
  }

  async cancelDeletion(userId: string): Promise<{ cancelled: boolean }> {
    await this.userModel.updateOne({ _id: userId }, { $unset: { deletionRequestedAt: 1 } });
    await this.auditService.record({ actorId: userId, action: 'USER_DELETION_CANCELLED', targetType: 'User', targetId: userId });
    return { cancelled: true };
  }
}
