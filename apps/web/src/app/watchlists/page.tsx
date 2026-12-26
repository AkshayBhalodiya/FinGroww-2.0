'use client';

import { useEffect, useState } from 'react';
import { WatchlistDto } from '@atp/types';
import { colors } from '@atp/ui-tokens';
import { Card, EmptyState, ErrorState, LoadingState } from '../../components/ui/Primitives';
import { apiClient } from '../../lib/api';

export default function WatchlistsPage() {
  const [lists, setLists] = useState<WatchlistDto[]>([]);
  const [newName, setNewName] = useState('');
  const [symbolInput, setSymbolInput] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  function load() {
    setLoading(true);
    apiClient
      .listWatchlists()
      .then((res) => setLists(res.data))
      .catch((err) => setError((err as Error).message))
      .finally(() => setLoading(false));
  }

  useEffect(() => {
    load();
  }, []);

  async function onCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!newName.trim()) return;
    setError(null);
    try {
      await apiClient.createWatchlist(newName.trim());
      setNewName('');
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function onAddItem(watchlistId: string) {
    if (!symbolInput.trim()) return;
    setError(null);
    try {
      await apiClient.addWatchlistItem(watchlistId, { symbol: symbolInput.trim() });
      setSymbolInput('');
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <Card title="Watchlists" subtitle="Organize instruments and track ideas across Web & Mobile">
      {error && <ErrorState message={error} />}
      <form onSubmit={onCreate} style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
        <input
          placeholder="New watchlist name (e.g. Swing Leaders)"
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          style={{ padding: 8, borderRadius: 6, backgroundColor: colors.bgElevated, color: colors.textPrimary, border: `1px solid ${colors.borderSubtle}`, flex: 1 }}
        />
        <button type="submit" style={{ padding: '8px 14px', borderRadius: 6, border: 'none', backgroundColor: colors.brandPrimary, color: '#fff', fontWeight: 600 }}>
          Create
        </button>
      </form>

      {loading && <LoadingState label="Loading watchlists..." />}
      {!loading && lists.length === 0 && (
        <EmptyState title="No watchlists yet" description="Create your first watchlist above." />
      )}

      <div style={{ display: 'grid', gap: 14 }}>
        {lists.map((wl) => (
          <div key={wl.id} style={{ padding: 14, borderRadius: 10, backgroundColor: colors.bgElevated, border: `1px solid ${colors.borderSubtle}` }}>
            <div style={{ fontWeight: 600, marginBottom: 8 }}>{wl.name}</div>
            <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
              <input
                placeholder="Add symbol (e.g. RELIANCE)"
                value={symbolInput}
                onChange={(e) => setSymbolInput(e.target.value)}
                style={{ padding: 6, borderRadius: 6, backgroundColor: colors.bgSurface, color: colors.textPrimary, border: `1px solid ${colors.borderSubtle}` }}
              />
              <button onClick={() => onAddItem(wl.id)} style={{ padding: '6px 12px', borderRadius: 6, border: 'none', backgroundColor: colors.bullish, color: '#fff' }}>
                Add Symbol
              </button>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {wl.items.map((item) => (
                <span key={item.id} style={{ padding: '4px 10px', borderRadius: 999, backgroundColor: colors.bgSurface, fontSize: '0.85rem' }}>
                  {item.symbol}
                </span>
              ))}
            </div>
          </div>
        ))}
      </div>
    </Card>
  );
}
