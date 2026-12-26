import { Injectable } from '@nestjs/common';
import { MarketEventDto, NewsArticleDto } from '@atp/types';

const H = 3600 * 1000;

interface Seed extends Omit<NewsArticleDto, 'publishedAt' | 'source'> {
  hoursAgo: number;
}

/** Sample headlines (CURATED_NEWS_FEED) with times relative to now; replace with a licensed news API. */
const SEED: Seed[] = [
  { id: 'news-1', title: 'Refining & telecom margins lift Nifty heavyweight sentiment', summary: 'Curated briefing item tracking large-cap earnings expectations.', sentiment: 'POSITIVE', instrumentTags: ['RELIANCE', 'NIFTY'], category: 'COMPANY', hoursAgo: 2 },
  { id: 'news-2', title: 'Private sector banks see steady credit growth ahead of quarterly updates', summary: 'Sectoral credit growth remains resilient across retail and SME books.', sentiment: 'POSITIVE', instrumentTags: ['ICICIBANK', 'HDFCBANK', 'BANKNIFTY'], category: 'COMPANY', hoursAgo: 4 },
  { id: 'news-3', title: 'TCS announces record date for interim dividend', summary: 'Board approves interim dividend; record date announced ahead of Q3 results.', sentiment: 'NEUTRAL', instrumentTags: ['TCS'], category: 'COMPANY', hoursAgo: 4 },
  { id: 'news-4', title: 'Share market today: Nifty 50 and Bank Nifty post-market summary', summary: 'Benchmarks end the session marginally higher in a range-bound day.', sentiment: 'NEUTRAL', instrumentTags: ['NIFTY', 'BANKNIFTY'], category: 'MARKETS', hoursAgo: 6 },
  { id: 'news-5', title: 'Auto sales data points to softer demand in entry-level segment', summary: 'Monthly dispatches show a slowdown in small-car volumes; utility vehicles remain firm.', sentiment: 'NEGATIVE', instrumentTags: ['TATAMOTORS'], category: 'COMPANY', hoursAgo: 8 },
  { id: 'news-6', title: 'RBI keeps liquidity comfortable; bond yields little changed', summary: 'System liquidity stays in surplus, easing pressure on short-term rates.', sentiment: 'POSITIVE', instrumentTags: ['NIFTY'], category: 'ECONOMY', hoursAgo: 12 },
  { id: 'news-7', title: 'Two mainboard and one SME IPO set to open this week', summary: 'Primary market stays active with defence and energy issues in focus.', sentiment: 'NEUTRAL', instrumentTags: [], category: 'IPO', hoursAgo: 20 },
  { id: 'news-8', title: 'IT services outlook cautious on discretionary spending', summary: 'Analysts flag muted deal conversions, but deal pipeline remains healthy.', sentiment: 'NEGATIVE', instrumentTags: ['INFY', 'TCS'], category: 'COMPANY', hoursAgo: 26 },
];

@Injectable()
export class NewsService {
  list(opts: { symbol?: string; category?: string; limit?: number } = {}, now = Date.now()): NewsArticleDto[] {
    const symbol = opts.symbol?.toUpperCase().trim();
    const category = opts.category?.toUpperCase().trim();
    const limit = Math.min(Math.max(opts.limit ?? 20, 1), 50);
    return SEED.filter((n) => (!symbol || n.instrumentTags.includes(symbol)) && (!category || n.category === category))
      .map(({ hoursAgo, ...n }) => ({ ...n, source: 'CURATED_NEWS_FEED', publishedAt: new Date(now - hoursAgo * H).toISOString() }))
      .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt))
      .slice(0, limit);
  }

  events(now = Date.now()): MarketEventDto[] {
    const d = new Date(now);
    d.setUTCHours(0, 0, 0, 0);
    while (d.getUTCDay() !== 4) d.setUTCDate(d.getUTCDate() + 1);
    return [
      { id: 'evt-1', title: 'NIFTY Weekly F&O Expiry', eventType: 'EXPIRY', symbol: 'NIFTY', scheduledAt: d.toISOString(), source: 'NSE_CALENDAR' },
      { id: 'evt-2', title: 'TCS Quarterly Results', eventType: 'EARNINGS', symbol: 'TCS', scheduledAt: new Date(now + 5 * 24 * H).toISOString(), source: 'EXCHANGE_FILINGS' },
    ];
  }
}
