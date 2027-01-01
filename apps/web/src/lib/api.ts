import { ApiClientError, AtpApiClient } from '@atp/api-client';

const baseUrl = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';

const read = (key: string) => (typeof window === 'undefined' ? null : window.localStorage.getItem(key));

async function refreshWith(usedToken: string): Promise<boolean> {
  // Another tab refreshed while this one waited; reusing the old token would revoke the session.
  if (read('atp_refresh_token') !== usedToken) return read('atp_access_token') !== null;
  try {
    const res = await new AtpApiClient({ baseUrl }).refresh({ refreshToken: usedToken });
    window.localStorage.setItem('atp_access_token', res.data.accessToken);
    window.localStorage.setItem('atp_refresh_token', res.data.refreshToken);
    return true;
  } catch (err) {
    // Only a rejected token ends the session; a network failure keeps it for the next try.
    if (err instanceof ApiClientError && (err.statusCode === 401 || err.statusCode === 403)) {
      window.localStorage.removeItem('atp_access_token');
      window.localStorage.removeItem('atp_refresh_token');
      if (window.location.pathname !== '/login') window.location.assign('/login');
    }
    return false;
  }
}

// Access tokens live 15 minutes. Parallel 401s share one refresh, also across tabs.
let refreshing: Promise<boolean> | null = null;
function refreshSession(): Promise<boolean> {
  const usedToken = read('atp_refresh_token');
  if (!usedToken) return Promise.resolve(false);
  const locked = async (): Promise<boolean> =>
    navigator.locks
      ? await navigator.locks.request('atp-token-refresh', () => refreshWith(usedToken))
      : await refreshWith(usedToken);
  refreshing ??= locked().finally(() => {
    refreshing = null;
  });
  return refreshing;
}

export const apiClient = new AtpApiClient({
  baseUrl,
  getAccessToken: () => read('atp_access_token'),
  onUnauthorized: refreshSession,
});

/** Places a paper order, asking first unless the user turned confirmation off in Settings. */
export async function submitOrderWithConfirm(payload: Parameters<AtpApiClient['submitPaperOrder']>[0]) {
  // If preferences cannot be read, ask: the safe default.
  const confirm = await apiClient
    .getPreferences()
    .then((r) => r.data.confirmBeforeOrder)
    .catch(() => true);
  if (confirm) {
    const price = payload.requestedPrice.toLocaleString('en-IN');
    const limit = payload.orderType === 'LIMIT' ? `at ₹${price} or better` : null;
    const terms = payload.triggerPrice
      ? `${limit ?? 'at market'} once the price reaches ₹${payload.triggerPrice.toLocaleString('en-IN')}`
      : (limit ?? `at about ₹${price}`);
    const ok = window.confirm(`Place paper order?\n${payload.side} ${payload.quantity} x ${payload.symbol} ${terms}`);
    if (!ok) throw new Error('Order cancelled. Nothing was placed.');
  }
  return apiClient.submitPaperOrder(payload);
}
