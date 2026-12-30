'use client';

import { useEffect, useMemo, useState } from 'react';
import { Card } from './ui/Primitives';
import { useLiveMarket } from './AppShell';
import { apiClient } from '../lib/api';

export function MarketSentimentCompass() {
  const { overview } = useLiveMarket();
  const [pcr, setPcr] = useState<number | null>(null);

  useEffect(() => {
    let alive = true;
    apiClient
      .getOptionChain('NIFTY', undefined, 5)
      .then((r) => {
        if (alive) setPcr(r.data.pcr);
      })
      .catch(() => {});
    return () => { alive = false; };
  }, []);

  const compass = useMemo(() => {
    const nifty = overview?.indices.find((i) => i.symbol === 'NIFTY');
    const vix = overview?.indices.find((i) => i.symbol === 'INDIAVIX');
    const adv = overview?.breadth.advances ?? 0;
    const dec = overview?.breadth.declines ?? 0;
    const total = Math.max(1, adv + dec);
    const advPct = Math.round((adv / total) * 100);

    const idxScore = nifty ? Math.max(-25, Math.min(25, Math.round(nifty.changePercent * 18))) : 0;
    const breadthScore = Math.round(((advPct - 50) / 50) * 25);
    const pcrScore = pcr !== null ? Math.max(-20, Math.min(20, Math.round((pcr - 1) * 40))) : 0;
    const vixScore = vix ? (vix.lastPrice <= 14 ? 15 : vix.lastPrice >= 18 ? -15 : 0) : 0;
    const momScore = overview?.gainers.length && overview?.losers.length
      ? Math.max(-15, Math.min(15, Math.round(((overview.gainers[0]?.changePercent ?? 0) + (overview.losers[0]?.changePercent ?? 0)) * 3)))
      : 0;

    const totalScore = Math.max(-100, Math.min(100, idxScore + breadthScore + pcrScore + vixScore + momScore));
    const label =
      totalScore >= 35 ? 'STRONGLY BULLISH' :
      totalScore >= 12 ? 'BULLISH' :
      totalScore <= -35 ? 'STRONGLY BEARISH' :
      totalScore <= -12 ? 'BEARISH' : 'SIDEWAYS / NEUTRAL';

    return { totalScore, label, advPct, idxScore, breadthScore, pcrScore, vixScore, momScore, vixPrice: vix?.lastPrice };
  }, [overview, pcr]);

  const tone = compass.totalScore >= 12 ? 'var(--bullish)' : compass.totalScore <= -12 ? 'var(--bearish)' : 'var(--warning)';

  return (
    <Card
      title="Market Sentiment Compass"
      subtitle={`5-Factor Live Score: ${compass.totalScore >= 0 ? '+' : ''}${compass.totalScore}/100 · ${compass.label}`}
    >
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10 }} className="tabular-nums">
        <div style={{ padding: 10, borderRadius: 8, backgroundColor: 'var(--bg-elevated)', fontSize: '0.8125rem' }}>
          <div style={{ color: 'var(--text-secondary)', fontSize: '0.75rem' }}>Bias</div>
          <div style={{ fontWeight: 500, color: tone, marginTop: 2 }}>{compass.label}</div>
        </div>
        <div style={{ padding: 10, borderRadius: 8, backgroundColor: 'var(--bg-elevated)', fontSize: '0.8125rem' }}>
          <div style={{ color: 'var(--text-secondary)', fontSize: '0.75rem' }}>Index Trend</div>
          <div style={{ fontWeight: 500, marginTop: 2 }}>{compass.idxScore >= 0 ? '+' : ''}{compass.idxScore} / 25</div>
        </div>
        <div style={{ padding: 10, borderRadius: 8, backgroundColor: 'var(--bg-elevated)', fontSize: '0.8125rem' }}>
          <div style={{ color: 'var(--text-secondary)', fontSize: '0.75rem' }}>Breadth ({compass.advPct}% Adv)</div>
          <div style={{ fontWeight: 500, marginTop: 2 }}>{compass.breadthScore >= 0 ? '+' : ''}{compass.breadthScore} / 25</div>
        </div>
        <div style={{ padding: 10, borderRadius: 8, backgroundColor: 'var(--bg-elevated)', fontSize: '0.8125rem' }}>
          <div style={{ color: 'var(--text-secondary)', fontSize: '0.75rem' }}>NIFTY PCR ({pcr ?? '—'})</div>
          <div style={{ fontWeight: 500, marginTop: 2 }}>{compass.pcrScore >= 0 ? '+' : ''}{compass.pcrScore} / 20</div>
        </div>
        <div style={{ padding: 10, borderRadius: 8, backgroundColor: 'var(--bg-elevated)', fontSize: '0.8125rem' }}>
          <div style={{ color: 'var(--text-secondary)', fontSize: '0.75rem' }}>India VIX ({compass.vixPrice ?? '—'})</div>
          <div style={{ fontWeight: 500, marginTop: 2 }}>{compass.vixScore >= 0 ? '+' : ''}{compass.vixScore} / 15</div>
        </div>
      </div>
    </Card>
  );
}
