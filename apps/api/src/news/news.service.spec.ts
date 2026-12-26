import { NewsService } from './news.service';

describe('NewsService', () => {
  const svc = new NewsService();
  const now = Date.parse('2026-12-24T06:00:00Z');

  it('returns newest first with relative timestamps and source label', () => {
    const list = svc.list({}, now);
    expect(list[0].id).toBe('news-1');
    expect(list[0].publishedAt).toBe('2026-12-24T04:00:00.000Z');
    expect(list.every((n) => n.source === 'CURATED_NEWS_FEED')).toBe(true);
    const times = list.map((n) => n.publishedAt);
    expect([...times].sort().reverse()).toEqual(times);
  });

  it('filters by symbol, category and clamps limit', () => {
    expect(svc.list({ symbol: 'tcs' }, now).map((n) => n.id).sort()).toEqual(['news-3', 'news-8']);
    expect(svc.list({ category: 'ipo' }, now)).toHaveLength(1);
    expect(svc.list({ limit: 2 }, now)).toHaveLength(2);
    expect(svc.list({ limit: -5 }, now)).toHaveLength(1);
  });

  it('events: next expiry is a Thursday', () => {
    const e = svc.events(now)[0];
    expect(new Date(e.scheduledAt).getUTCDay()).toBe(4);
  });
});
