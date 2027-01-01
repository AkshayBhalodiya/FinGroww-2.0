import type { PaperAccountDto } from '@atp/types';
import { apiClient } from './api';

/**
 * The portfolio an order goes to: the one picked in the header, else the newest (what the header
 * then shows). A first portfolio is made when there is none.
 */
export async function tradingAccount(): Promise<PaperAccountDto> {
  const accounts = (await apiClient.listPaperAccounts()).data;
  const saved = window.localStorage.getItem('atp_active_paper_account');
  return accounts.find((a) => a.id === saved) ?? accounts[0] ?? (await apiClient.createPaperAccount('Virtual Desk')).data;
}
