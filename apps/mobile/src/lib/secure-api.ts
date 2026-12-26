import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { AtpApiClient } from '@atp/api-client';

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
const storage = {
  set: (k: string, v: string): Promise<void> =>
    isWeb ? Promise.resolve(void ls?.setItem(k, v)) : SecureStore.setItemAsync(k, v),
  get: (k: string): Promise<string | null> =>
    isWeb ? Promise.resolve(ls?.getItem(k) ?? null) : SecureStore.getItemAsync(k),
  remove: (k: string): Promise<void> =>
    isWeb ? Promise.resolve(void ls?.removeItem(k)) : SecureStore.deleteItemAsync(k),
};

export async function saveTokens(accessToken: string, refreshToken: string): Promise<void> {
  await storage.set(ACCESS_TOKEN_KEY, accessToken);
  await storage.set(REFRESH_TOKEN_KEY, refreshToken);
}

export async function getAccessToken(): Promise<string | null> {
  return storage.get(ACCESS_TOKEN_KEY);
}

export async function clearTokens(): Promise<void> {
  await storage.remove(ACCESS_TOKEN_KEY);
  await storage.remove(REFRESH_TOKEN_KEY);
}

const baseUrl = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:4000';

export const mobileApiClient = new AtpApiClient({
  baseUrl,
  getAccessToken,
});
