import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { AtpApiClient, ApiClientError } from '@atp/api-client';

declare const process: { env: Record<string, string | undefined> };

const ACCESS_TOKEN_KEY = 'atp_access_token';
const REFRESH_TOKEN_KEY = 'atp_refresh_token';

// SecureStore (Keychain/Keystore) on devices. Browsers have none, so the web preview falls back to
// localStorage — fine for development, never used for the production native apps.
const isWeb = Platform.OS === 'web';
const ls = (
  globalThis as unknown as {
    localStorage?: { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void };
  }
).localStorage;
export const storage = {
  set: (k: string, v: string): Promise<void> =>
    isWeb ? Promise.resolve(void ls?.setItem(k, v)) : SecureStore.setItemAsync(k, v),
  get: (k: string): Promise<string | null> =>
    isWeb ? Promise.resolve(ls?.getItem(k) ?? null) : SecureStore.getItemAsync(k),
  remove: (k: string): Promise<void> =>
    isWeb ? Promise.resolve(void ls?.removeItem(k)) : SecureStore.deleteItemAsync(k),
};

// Screens subscribe so that a session which dies mid-use shows the sign-in prompt at once.
const sessionListeners = new Set<(signedIn: boolean) => void>();
export function onSessionChange(listener: (signedIn: boolean) => void): () => void {
  sessionListeners.add(listener);
  return () => void sessionListeners.delete(listener);
}

export async function saveTokens(accessToken: string, refreshToken: string): Promise<void> {
  await storage.set(ACCESS_TOKEN_KEY, accessToken);
  await storage.set(REFRESH_TOKEN_KEY, refreshToken);
  sessionListeners.forEach((l) => l(true));
}

export async function getAccessToken(): Promise<string | null> {
  return storage.get(ACCESS_TOKEN_KEY);
}

export async function clearTokens(): Promise<void> {
  await storage.remove(ACCESS_TOKEN_KEY);
  await storage.remove(REFRESH_TOKEN_KEY);
  sessionListeners.forEach((l) => l(false));
}

export const apiBaseUrl = (process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:4000').replace(/\/+$/, '');

// Access tokens live 15 minutes. The refresh token rotates on every use, so parallel 401s share one call.
let refreshing: Promise<boolean> | null = null;
export function refreshSession(): Promise<boolean> {
  refreshing ??= (async () => {
    const refreshToken = await storage.get(REFRESH_TOKEN_KEY);
    if (!refreshToken) return false;
    try {
      const res = await new AtpApiClient({ baseUrl: apiBaseUrl }).refresh({ refreshToken });
      await saveTokens(res.data.accessToken, res.data.refreshToken);
      return true;
    } catch (err) {
      // Only a rejected token ends the session; a network failure keeps it for the next try.
      if (err instanceof ApiClientError && (err.statusCode === 401 || err.statusCode === 403)) await clearTokens();
      return false;
    }
  })().finally(() => {
    refreshing = null;
  });
  return refreshing;
}

export const mobileApiClient = new AtpApiClient({
  baseUrl: apiBaseUrl,
  getAccessToken,
  onUnauthorized: refreshSession,
});
