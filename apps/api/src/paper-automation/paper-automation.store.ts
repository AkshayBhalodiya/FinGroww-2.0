import { RiskState } from '../risk/risk-supervisor';

export interface AutomationSettings {
  accountId: string;
  userId: string;
  enabled: boolean;
  symbols: string[];
  quantity: number;
}

export interface SignalRecord {
  id: string;
  key: string;
  accountId: string;
  userId: string;
  symbol: string;
  kind: 'ENTRY' | 'REJECTION';
  status: 'PENDING' | 'OPEN' | 'CLOSED' | 'REJECTED';
  reason: string;
  quantity: number;
  entry: number;
  stop: number;
  target: number;
  highestSinceEntry: number;
  /** Last quote price seen for this position; used to square off when the quote is missing. */
  lastPrice: number | null;
  openedAt: Date;
  barTime: Date | null;
  exitReason: string | null;
}

export type NewSignal = Omit<SignalRecord, 'id' | 'highestSinceEntry' | 'exitReason' | 'lastPrice'>;

/** Persistence port for the automation service. The Mongo implementation is in paper-automation.mongo-store.ts. */
export interface PaperAutomationStore {
  listEnabledSettings(): Promise<AutomationSettings[]>;
  getSettings(accountId: string): Promise<AutomationSettings | null>;
  loadHolidays(): Promise<Set<string>>;
  accountCash(accountId: string): Promise<number | null>;
  getRiskState(userId: string): Promise<RiskState | null>;
  saveRiskState(userId: string, state: RiskState): Promise<void>;
  openEntries(accountId: string): Promise<SignalRecord[]>;
  /** Returns null when a signal with the same key already exists (idempotency). */
  createSignal(signal: NewSignal): Promise<SignalRecord | null>;
  updateSignal(id: string, patch: Partial<SignalRecord>): Promise<void>;
}
