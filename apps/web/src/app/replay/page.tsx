'use client';

import { useEffect, useState } from 'react';
import { ReplaySessionDto } from '@atp/types';
import { colors } from '@atp/ui-tokens';
import { Card, ErrorState } from '../../components/ui/Primitives';
import { apiClient } from '../../lib/api';

export default function ReplayPage() {
  const [session, setSession] = useState<ReplaySessionDto | null>(null);
  const [symbol, setSymbol] = useState('RELIANCE');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!session || session.state !== 'PLAYING') return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const stepForward = async () => {
      try {
        const result = await apiClient.controlReplay(session.id, 'STEP');
        if (!active) return;
        setSession(result.data);
        if (result.data.state === 'PLAYING') timer = setTimeout(() => void stepForward(), 900);
      } catch (err) {
        if (active) {
          setError((err as Error).message);
          setSession((current) => current ? { ...current, state: 'PAUSED' } : current);
        }
      }
    };
    timer = setTimeout(() => void stepForward(), 900);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [session?.id, session?.state]);

  async function onStart() {
    setError(null);
    try {
      const res = await apiClient.createReplaySession(symbol, '15m');
      setSession(res.data);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function onControl(action: 'PLAY' | 'PAUSE' | 'STEP' | 'SEEK', seekIndex?: number) {
    if (!session) return;
    setError(null);
    try {
      const res = await apiClient.controlReplay(session.id, action, seekIndex);
      setSession(res.data);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <Card title="Trade Replay" subtitle="Step through a generated sample session">
      <div style={{ padding: 12, borderRadius: 10, backgroundColor: 'rgba(251, 191, 36, 0.12)', border: `1px solid ${colors.warning}`, color: colors.textSecondary, marginBottom: 14 }}>
        Replay currently uses illustrative generated candles, not exchange historical prices. Symbol and timeframe label the session only.
      </div>
      {error && <ErrorState message={error} />}
      {!session ? (
        <div style={{ display: 'flex', gap: 8 }}>
          <input value={symbol} onChange={(e) => setSymbol(e.target.value)} style={{ padding: 8, borderRadius: 6, backgroundColor: colors.bgElevated, color: colors.textPrimary, border: `1px solid ${colors.borderSubtle}` }} />
          <button onClick={onStart} style={{ padding: '8px 14px', borderRadius: 6, border: 'none', backgroundColor: colors.brandPrimary, color: '#fff', fontWeight: 600 }}>
            Start Replay Session
          </button>
        </div>
      ) : (
        <div style={{ display: 'grid', gap: 14 }}>
          <div>
            <strong>{session.symbol}</strong> ({session.timeframe}) • State: {session.state} • Bar {session.cursorIndex + 1}/{session.totalBars} • {session.freshness}
          </div>
          {session.currentBar && (
            <div style={{ padding: 14, borderRadius: 8, backgroundColor: colors.bgElevated }}>
              O: {session.currentBar.open} | H: {session.currentBar.high} | L: {session.currentBar.low} | C: {session.currentBar.close} | Vol: {session.currentBar.volume}
            </div>
          )}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {session.state === 'PLAYING' ? (
              <button onClick={() => onControl('PAUSE')} style={{ padding: '8px 14px', borderRadius: 8, border: 'none', backgroundColor: colors.brandPrimary, color: '#fff' }}>Pause</button>
            ) : (
              <button disabled={session.state === 'COMPLETED'} onClick={() => onControl('PLAY')} style={{ padding: '8px 14px', borderRadius: 8, border: 'none', backgroundColor: colors.brandPrimary, color: '#fff' }}>Play</button>
            )}
            <button disabled={session.state !== 'PAUSED'} onClick={() => onControl('STEP')} style={{ padding: '8px 14px', borderRadius: 8, border: '1px solid ' + colors.borderSubtle, backgroundColor: colors.bgElevated, color: colors.textPrimary }}>Step Forward</button>
            <button onClick={() => onControl('SEEK', 0)} style={{ padding: '8px 14px', borderRadius: 8, border: '1px solid ' + colors.borderSubtle, backgroundColor: colors.bgElevated, color: colors.textPrimary }}>Restart</button>
          </div>
        </div>
      )}
    </Card>
  );
}
