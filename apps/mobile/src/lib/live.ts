import { useCallback, useEffect, useState } from 'react';
import { io } from 'socket.io-client';
import { MarketOverviewData } from '@atp/types';
import { apiBaseUrl, mobileApiClient } from './secure-api';

/** Live market snapshot: WebSocket first, with a REST poll while the socket is down. */
export function useLiveMarket() {
  const [overview, setOverview] = useState<MarketOverviewData | null>(null);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      const res = await mobileApiClient.getMarketOverview();
      setOverview(res.data);
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    }
  }, []);

  useEffect(() => {
    void reload();
    const socket = io(`${apiBaseUrl}/ws`, { transports: ['websocket', 'polling'], reconnectionDelay: 1000 });
    socket.on('connect', () => setConnected(true));
    socket.on('disconnect', () => setConnected(false));
    socket.on('market.overview.updated', (data: MarketOverviewData) => {
      setOverview(data);
      setError(null);
    });
    const poll = setInterval(() => {
      if (!socket.connected) void reload();
    }, 3000);
    return () => {
      clearInterval(poll);
      socket.disconnect();
    };
  }, [reload]);

  return { overview, connected, error, reload };
}
