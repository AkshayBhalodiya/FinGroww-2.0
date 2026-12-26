/** In-memory doubles for PaperAutomationService tests and the replay test. Not used in production code. */
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { OhlcvBar } from '../strategy/indicators';
import { RiskState } from '../risk/risk-supervisor';
import { IntradayBarSource } from './intraday-bars';
import { AutomationSettings, NewSignal, PaperAutomationStore, SignalRecord } from './paper-automation.store';

export class MemoryStore implements PaperAutomationStore {
  settings = new Map<string, AutomationSettings>();
  holidays = new Set<string>();
  cash = new Map<string, number>();
  risk = new Map<string, RiskState>();
  signals: SignalRecord[] = [];
  private seq = 0;

  async listEnabledSettings(): Promise<AutomationSettings[]> {
    return [...this.settings.values()].filter((s) => s.enabled);
  }
  async getSettings(accountId: string): Promise<AutomationSettings | null> {
    return this.settings.get(accountId) ?? null;
  }
  async loadHolidays(): Promise<Set<string>> {
    return new Set(this.holidays);
  }
  async accountCash(accountId: string): Promise<number | null> {
    return this.cash.get(accountId) ?? null;
  }
  async getRiskState(userId: string): Promise<RiskState | null> {
    return this.risk.get(userId) ?? null;
  }
  async saveRiskState(userId: string, state: RiskState): Promise<void> {
    this.risk.set(userId, state);
  }
  async openEntries(accountId: string): Promise<SignalRecord[]> {
    return this.signals.filter((s) => s.accountId === accountId && s.kind === 'ENTRY' && s.status === 'OPEN');
  }
  async createSignal(s: NewSignal): Promise<SignalRecord | null> {
    if (this.signals.some((x) => x.key === s.key)) return null;
    const rec: SignalRecord = { ...s, id: `sig${++this.seq}`, highestSinceEntry: s.entry, lastPrice: s.entry, exitReason: null };
    this.signals.push(rec);
    return rec;
  }
  async updateSignal(id: string, patch: Partial<SignalRecord>): Promise<void> {
    const i = this.signals.findIndex((x) => x.id === id);
    if (i < 0) throw new Error(`no signal ${id}`);
    this.signals[i] = { ...this.signals[i], ...patch };
  }
}

export class FakeOrders {
  /** accountId -> owning userId. Unknown accounts are NotFound, other users' accounts are Forbidden, as in PaperTradingService. */
  owners: Record<string, string> = {};
  async getAccount(userId: string, id: string): Promise<{ id: string }> {
    const owner = this.owners[id];
    if (!owner) throw new NotFoundException({ code: 'PAPER_ACCOUNT_NOT_FOUND', message: 'Paper account not found' });
    if (owner !== userId) throw new ForbiddenException({ code: 'FORBIDDEN_PAPER_ACCOUNT', message: 'Access denied' });
    return { id };
  }
  calls: Array<{ userId: string; payload: { accountId: string; symbol: string; side: string; quantity: number; requestedPrice: number; clientOrderId: string; orderType: string } }> = [];
  async submitOrder(userId: string, payload: FakeOrders['calls'][number]['payload']): Promise<unknown> {
    this.calls.push({ userId, payload });
    return {};
  }
}

export class FakeQuotes {
  prices = new Map<string, { price: number; asOf: Date }>();
  async getQuote(symbol: string): Promise<{ price: number; asOf: Date } | null> {
    return this.prices.get(symbol) ?? null;
  }
}

/** Returns only bars that had completed (open + 15 minutes) by `now`. */
export class FakeBars implements IntradayBarSource {
  bars: OhlcvBar[] = [];
  async getClosedBars15m(_symbol: string, now: Date): Promise<OhlcvBar[] | null> {
    return this.bars.filter((b) => new Date(b.openTime).getTime() + 15 * 60_000 <= now.getTime());
  }
}

/** `count` bars ending with the one that opens at `lastOpenIso`. Closes rise 0.1 per bar; the last bar has 1.5x volume. */
export function risingSeries(count: number, lastOpenIso: string): OhlcvBar[] {
  const last = Date.parse(lastOpenIso);
  return Array.from({ length: count }, (_, i) => {
    const close = 100 + 0.1 * i;
    return {
      openTime: new Date(last - (count - 1 - i) * 15 * 60_000).toISOString(),
      open: close,
      high: close + 1,
      low: close - 1,
      close,
      volume: i === count - 1 ? 150 : 100,
      isClosed: true,
    };
  });
}
