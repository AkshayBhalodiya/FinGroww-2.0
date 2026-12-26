/**
 * Paper automation tick (P2, P3, A2, A5, A7, A8). One call per account per minute.
 * Order: flag and account checks, session (holiday, weekend, 15:15 cutoff), exits for open
 * entries, then entries. Only paper orders are ever submitted (D3).
 */
import { SetupDirection } from '@atp/types';
import { OhlcvBar, computeEma, round2 } from '../strategy/indicators';
import { computeSessionVwap } from '../strategy/indicators-extended';
import { istParts, sessionStatus } from '../strategy/session-calendar';
import { DEFAULT_RISK_LIMITS, RiskLimits, RiskState, evaluateEntry as evaluateRiskEntry, recordExit } from '../risk/risk-supervisor';
import { evaluateEntry } from './entry-rules';
import { evaluateExit, ExitParams } from './exit-rules';
import { IntradayBarSource } from './intraday-bars';
import { PaperAutomationStore, SignalRecord } from './paper-automation.store';

export const EXIT_PARAMS: ExitParams = { breakevenAtProgress: 0.45, lockAtProgress: 0.9, lockFraction: 0.7, maxHoldMinutes: 240 };
export const MAX_QUOTE_AGE_SECONDS = 60;
const SQUARE_OFF_MINUTES = 15 * 60 + 15;

export interface TickResult {
  action: 'NONE' | 'ENTERED' | 'EXITED';
  reason?: string;
}

/** Snapshot of one paper session for its owner (P7). accountId is null when the caller has no such account. */
export interface SessionSnapshot {
  accountId: string | null;
  label: 'SIMULATED';
  snapshotAt: string;
  enabled: boolean;
  symbols: string[];
  openPositions: Array<{ symbol: string; quantity: number; entry: number; stop: number; target: number; lastPrice: number | null; status: string }>;
}

export interface OrderPort {
  getAccount(userId: string, id: string): Promise<unknown>;
  submitOrder(
    userId: string,
    payload: {
      accountId: string;
      symbol: string;
      side: SetupDirection;
      orderType: 'MARKET' | 'LIMIT';
      quantity: number;
      requestedPrice: number;
      clientOrderId: string;
    },
  ): Promise<unknown>;
}

export interface QuotePort {
  getQuote(symbol: string): Promise<{ price: number; asOf: Date } | null>;
}

export interface RealtimePort {
  emitToUser(userId: string, event: 'paper.session' | 'paper.signal', payload: unknown): void;
}

/** Indicator inputs for the entry rule, from closed bars. Null while history is too short. */
function entryFeatures(bars: OhlcvBar[]) {
  const closes = bars.map((b) => b.close);
  const ema20 = computeEma(closes, 20);
  const ema50 = computeEma(closes, 50);
  const ema20Prev = computeEma(closes.slice(0, -1), 20);
  const vwap = computeSessionVwap(bars)[bars.length - 1];
  if (ema20 === null || ema50 === null || ema20Prev === null || Number.isNaN(vwap)) return null;
  const prior = bars.slice(-21, -1).map((b) => b.volume);
  const avgVolume20 = prior.reduce((a, b) => a + b, 0) / Math.max(prior.length, 1);
  return { ema20, ema20Prev, ema50, sessionVwap: vwap, avgVolume20, latestVolume: bars[bars.length - 1].volume };
}

export class PaperAutomationService {
  constructor(
    private readonly store: PaperAutomationStore,
    private readonly orders: OrderPort,
    private readonly quotes: QuotePort,
    private readonly bars: IntradayBarSource,
    private readonly realtime: RealtimePort | undefined,
    private readonly env: NodeJS.ProcessEnv = process.env,
  ) {}

  /**
   * The caller's own paper session, sent to one socket on subscribe (P7). Any account the caller does not own,
   * or that does not exist, gives the empty snapshot, so nothing about another account is revealed.
   */
  async sessionSnapshot(userId: string, accountId: string): Promise<SessionSnapshot> {
    const empty: SessionSnapshot = { accountId: null, label: 'SIMULATED', snapshotAt: new Date().toISOString(), enabled: false, symbols: [], openPositions: [] };
    try {
      await this.orders.getAccount(userId, accountId);
    } catch {
      return empty;
    }
    const settings = await this.store.getSettings(accountId);
    const open = await this.store.openEntries(accountId);
    return {
      accountId,
      label: 'SIMULATED',
      snapshotAt: new Date().toISOString(),
      enabled: settings?.enabled ?? false,
      symbols: settings?.symbols ?? [],
      openPositions: open.map((s) => ({
        symbol: s.symbol,
        quantity: s.quantity,
        entry: s.entry,
        stop: s.stop,
        target: s.target,
        lastPrice: s.lastPrice,
        status: s.status,
      })),
    };
  }

  automationEnabled(): boolean {
    return this.env.PAPER_AUTOMATION_ENABLED === 'true' && this.env.NODE_ENV !== 'production';
  }

  private limits(): RiskLimits {
    return { ...DEFAULT_RISK_LIMITS, killSwitch: this.env.PAPER_KILL_SWITCH === 'true' };
  }

  private emit(userId: string, event: 'paper.session' | 'paper.signal', payload: unknown): void {
    this.realtime?.emitToUser(userId, event, payload);
  }

  async tick(now: Date, userId: string, accountId: string): Promise<TickResult> {
    if (!this.automationEnabled()) return { action: 'NONE', reason: 'AUTOMATION_DISABLED' };
    const settings = await this.store.getSettings(accountId);
    if (!settings || !settings.enabled || settings.userId !== userId) return { action: 'NONE', reason: 'AUTOMATION_OFF' };

    const session = sessionStatus(now, await this.store.loadHolidays());
    this.emit(userId, 'paper.session', { accountId, ...session, at: now.toISOString() });
    if (!session.open) return { action: 'NONE', reason: session.reason };

    const open = await this.store.openEntries(accountId);
    let state = await this.refreshRisk(userId, accountId, now, open.length);

    let exited: string | null = null;
    for (const pos of open) {
      const quote = await this.quotes.getQuote(pos.symbol);
      // No quote: square off at the last known price once the cutoff has passed (Review Focus 4); otherwise wait.
      const price = quote ? quote.price : istParts(now).minutes >= SQUARE_OFF_MINUTES ? pos.lastPrice : null;
      if (price === null) continue;
      const highest = Math.max(pos.highestSinceEntry, price);
      const decision = evaluateExit(
        { entry: pos.entry, stop: pos.stop, target: pos.target, openedAt: pos.openedAt, highestSinceEntry: highest },
        now,
        price,
        EXIT_PARAMS,
      );
      if (!decision.exit) {
        const stop = decision.newStop ?? pos.stop;
        if (stop !== pos.stop || highest !== pos.highestSinceEntry || (quote && price !== pos.lastPrice)) {
          await this.store.updateSignal(pos.id, { stop, highestSinceEntry: highest, lastPrice: price });
        }
        continue;
      }
      await this.orders.submitOrder(userId, {
        accountId,
        symbol: pos.symbol,
        side: SetupDirection.SELL,
        orderType: 'MARKET',
        quantity: pos.quantity,
        requestedPrice: price,
        clientOrderId: `exit-${pos.id}`,
      });
      state = recordExit(state, { pnl: round2((price - pos.entry) * pos.quantity), now }, this.limits());
      await this.store.updateSignal(pos.id, { status: 'CLOSED', exitReason: decision.exit, highestSinceEntry: highest, lastPrice: price });
      this.emit(userId, 'paper.signal', { accountId, symbol: pos.symbol, action: 'EXIT', reason: decision.exit, at: now.toISOString(), label: 'SIMULATED' });
      exited = exited ?? decision.exit;
    }
    if (exited) {
      await this.store.saveRiskState(userId, state);
      return { action: 'EXITED', reason: exited };
    }

    if (!session.entryAllowed) return { action: 'NONE', reason: session.reason ?? 'OUTSIDE_SESSION' };

    let last = 'NO_SETUP';
    for (const symbol of settings.symbols) {
      const closed = ((await this.bars.getClosedBars15m(symbol, now)) ?? []).filter((b) => b.isClosed !== false);
      if (closed.length === 0) {
        last = 'NO_BARS';
        continue;
      }
      const quote = await this.quotes.getQuote(symbol);
      if (!quote) {
        last = 'NO_QUOTE';
        continue;
      }
      const features = entryFeatures(closed);
      if (!features) {
        last = 'NO_SETUP';
        continue;
      }
      const decision = evaluateEntry({
        bars15m: closed,
        livePrice: quote.price,
        quoteAgeSeconds: (now.getTime() - quote.asOf.getTime()) / 1000,
        maxQuoteAgeSeconds: MAX_QUOTE_AGE_SECONDS,
        ...features,
      });
      if (decision.reason === 'STALE_FEED') {
        const minute = Math.floor(now.getTime() / 60_000);
        await this.store.createSignal({
          key: `rej-${accountId}-${symbol}-${minute}-STALE_FEED`, accountId, userId, symbol, kind: 'REJECTION',
          status: 'REJECTED', reason: 'STALE_FEED', quantity: settings.quantity, entry: quote.price, stop: 0,
          target: 0, openedAt: now, barTime: null,
        });
        this.emit(userId, 'paper.signal', { accountId, symbol, action: 'REJECTED', reason: 'STALE_FEED', at: now.toISOString(), label: 'SIMULATED' });
        return { action: 'NONE', reason: 'STALE_FEED' };
      }
      if (!decision.signal || decision.stop === undefined || decision.target1 === undefined) {
        last = decision.reason ?? 'NO_SETUP';
        continue;
      }

      const rewardRisk = (decision.target1 - quote.price) / (quote.price - decision.stop);
      const verdict = evaluateRiskEntry(state, { rewardRisk, now }, this.limits());
      if (!verdict.allowed) {
        const minute = Math.floor(now.getTime() / 60_000);
        await this.store.createSignal({
          key: `rej-${accountId}-${symbol}-${minute}-${verdict.code}`, accountId, userId, symbol, kind: 'REJECTION',
          status: 'REJECTED', reason: verdict.code, quantity: settings.quantity, entry: quote.price, stop: decision.stop,
          target: decision.target1, openedAt: now, barTime: null,
        });
        this.emit(userId, 'paper.signal', { accountId, symbol, action: 'REJECTED', reason: verdict.code, at: now.toISOString(), label: 'SIMULATED' });
        return { action: 'NONE', reason: verdict.code };
      }

      const barTime = new Date(closed[closed.length - 1].openTime);
      const created = await this.store.createSignal({
        key: `entry-${accountId}-${symbol}-${barTime.getTime()}`, accountId, userId, symbol, kind: 'ENTRY', status: 'PENDING',
        reason: 'ENTRY', quantity: settings.quantity, entry: quote.price, stop: decision.stop, target: decision.target1,
        openedAt: now, barTime,
      });
      if (!created) {
        last = 'ALREADY_SIGNALLED';
        continue;
      }
      try {
        await this.orders.submitOrder(userId, {
          accountId, symbol, side: SetupDirection.BUY, orderType: 'MARKET', quantity: settings.quantity,
          requestedPrice: quote.price, clientOrderId: `auto-${created.id}`,
        });
      } catch {
        await this.store.updateSignal(created.id, { status: 'REJECTED', reason: 'ORDER_REJECTED' });
        return { action: 'NONE', reason: 'ORDER_REJECTED' };
      }
      await this.store.updateSignal(created.id, { status: 'OPEN' });
      this.emit(userId, 'paper.signal', {
        accountId, symbol, action: 'ENTRY', reason: 'ENTRY', at: now.toISOString(), barTime: barTime.toISOString(),
        entry: quote.price, stop: decision.stop, target: decision.target1, label: 'SIMULATED',
      });
      return { action: 'ENTERED' };
    }
    return { action: 'NONE', reason: last };
  }

  /** Rolls the IST day (start capital and day P&L) and stores the current open-position count. */
  private async refreshRisk(userId: string, accountId: string, now: Date, openPositions: number): Promise<RiskState> {
    const ymd = istParts(now).ymd;
    const cash = (await this.store.accountCash(accountId)) ?? 0;
    const stored = await this.store.getRiskState(userId);
    const base: RiskState = stored ?? { consecutiveLosses: 0, cooldownUntil: null, dayKey: ymd, dayStartCapital: cash, dayPnl: 0, openPositions };
    const state: RiskState =
      base.dayKey === ymd
        ? { ...base, openPositions }
        : { ...base, dayKey: ymd, dayStartCapital: cash, dayPnl: 0, openPositions };
    await this.store.saveRiskState(userId, state);
    return state;
  }
}

