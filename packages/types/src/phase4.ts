import { SetupDirection } from './trading';

export interface BrokerCapabilityDto {
  code: 'ZERODHA' | 'DHAN' | 'UPSTOX' | 'ANGEL_ONE';
  name: string;
  supportsEquity: boolean;
  supportsFno: boolean;
  supportsHoldingsSync: boolean;
  executionApproved: boolean;
}

export interface BrokerConnectionDto {
  id: string;
  broker: string;
  status: 'CONNECTED' | 'DISCONNECTED' | 'REVOKED';
  scopes: string[];
  lastSyncedAt?: string;
  createdAt: string;
}

export interface OrderPreviewRequest {
  connectionId: string;
  symbol: string;
  side: SetupDirection;
  quantity: number;
  orderType: 'MARKET' | 'LIMIT';
  price?: number;
}

export interface OrderPreviewResponse {
  previewId: string;
  symbol: string;
  side: SetupDirection;
  quantity: number;
  orderType: 'MARKET' | 'LIMIT';
  estimatedValue: number;
  brokerExecutionEnabled: boolean;
  warnings: string[];
}

export interface SubmitBrokerOrderRequest extends OrderPreviewRequest {
  explicitConfirmation: boolean;
  idempotencyKey: string;
}

export interface BrokerOrderDto {
  id: string;
  connectionId: string;
  symbol: string;
  side: SetupDirection;
  quantity: number;
  orderType: 'MARKET' | 'LIMIT';
  price?: number;
  status: 'PREVIEWED' | 'SUBMITTED' | 'REJECTED' | 'CANCELLED' | 'FILLED';
  createdAt: string;
}

export interface TaxPnlReportDto {
  financialYear: string;
  realizedEquityPnl: number;
  fnoTurnover: number;
  totalChargesRecorded: number;
  assumptions: string[];
  generatedAt: string;
}

export interface DeveloperApiKeyDto {
  id: string;
  name: string;
  prefix: string;
  scopes: string[];
  revoked: boolean;
  createdAt: string;
}
