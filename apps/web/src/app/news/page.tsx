'use client';

import { useEffect, useState } from 'react';
import { MarketEventDto, NewsArticleDto } from '@atp/types';
import { colors } from '@atp/ui-tokens';
import { Card, ErrorState, LoadingState } from '../../components/ui/Primitives';
import { SplitBar } from '../../components/ui/Charts';
import { apiClient } from '../../lib/api';

export default function NewsPage() {
  const [news, setNews] = useState<NewsArticleDto[]>([]);
  const [events, setEvents] = useState<MarketEventDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [category, setCategory] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    Promise.all([apiClient.listNews({ category: category || undefined }), apiClient.listEvents()])
      .then(([n, e]) => {
        setNews(n.data);
        setEvents(e.data);
      })
      .catch((err) => setError((err as Error).message))
      .finally(() => setLoading(false));
  }, [category]);

  return (
    <div style={{ display: 'grid', gap: 20 }}>
      <Card title="Market News & Sentiment" subtitle="Source-attributed market updates">
        <div style={{ padding: 12, borderRadius: 10, backgroundColor: 'rgba(251, 191, 36, 0.12)', border: `1px solid ${colors.warning}`, color: colors.textSecondary, marginBottom: 14 }}>
          Current news entries are curated MVP content, not a live news wire. Check each item&apos;s source before relying on it.
        </div>
        <div style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
          {['', 'MARKETS', 'COMPANY', 'ECONOMY', 'IPO'].map((c) => (
            <button key={c || 'ALL'} onClick={() => setCategory(c)} style={{ padding: '5px 12px', borderRadius: 16, border: `1px solid ${colors.borderSubtle}`, cursor: 'pointer', color: colors.textPrimary, backgroundColor: category === c ? colors.brandPrimary : 'transparent' }}>
              {c || 'All'}
            </button>
          ))}
        </div>
        {error && <ErrorState message={error} />}
        {loading && <LoadingState label="Loading news..." />}
        {news.length > 0 && (
          <div style={{ margin: '4px 0 14px' }}>
            <div style={{ fontSize: '0.82rem', fontWeight: 500, color: colors.textSecondary, marginBottom: 10 }}>Sentiment of these headlines</div>
            <SplitBar parts={[
              { label: 'Positive', value: news.filter((n) => n.sentiment === 'POSITIVE').length, color: colors.bullish },
              { label: 'Neutral', value: news.filter((n) => n.sentiment === 'NEUTRAL').length, color: colors.textMuted },
              { label: 'Negative', value: news.filter((n) => n.sentiment === 'NEGATIVE').length, color: colors.bearish },
            ]} />
          </div>
        )}
        {news.map((n) => (
          <div key={n.id} style={{ padding: 12, borderBottom: `1px solid ${colors.borderSubtle}` }}>
            <div style={{ fontWeight: 600 }}>{n.title}</div>
            <div style={{ fontSize: '0.85rem', color: colors.textSecondary, marginTop: 4 }}>{n.summary}</div>
            <div style={{ fontSize: '0.75rem', color: colors.info, marginTop: 4 }}>
              {n.source} • {new Date(n.publishedAt).toLocaleString()} • {n.sentiment}{n.instrumentTags.length ? ` • ${n.instrumentTags.join(', ')}` : ''}
            </div>
          </div>
        ))}
      </Card>

      <Card title="Events & Expiry Calendar" subtitle="Upcoming earnings, economic, and F&O expiries">
        {events.map((ev) => (
          <div key={ev.id} style={{ padding: 10, borderBottom: `1px solid ${colors.borderSubtle}`, display: 'flex', justifyContent: 'space-between' }}>
            <span><strong>{ev.title}</strong> ({ev.eventType})</span>
            <span style={{ color: colors.textSecondary }}>{new Date(ev.scheduledAt).toLocaleDateString()}</span>
          </div>
        ))}
      </Card>

    </div>
  );
}
