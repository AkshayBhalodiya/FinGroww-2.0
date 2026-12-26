import { AtpApiClient } from '@atp/api-client';

const baseUrl = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';

export const apiClient = new AtpApiClient({
  baseUrl,
  getAccessToken: () => {
    if (typeof window === 'undefined') return null;
    return window.localStorage.getItem('atp_access_token');
  },
});
