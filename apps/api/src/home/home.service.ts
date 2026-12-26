import { Injectable } from '@nestjs/common';
import {
  AcademyCourseDto,
  DataFreshness,
  HomeSummaryDto,
  IpoDto,
  MarketMood,
  MarketOverviewData,
  MfPortfolioDto,
  PortfolioDto,
  PriorityItemDto,
  QuarterlyResultDto,
} from '@atp/types';
import { AcademyService } from '../academy/academy.service';
import { IpoService } from '../ipo/ipo.service';
import { MarketOverviewService } from '../market-overview/market-overview.service';
import { MutualFundsService } from '../mutual-funds/mutual-funds.service';
import { PortfolioService } from '../portfolio/portfolio.service';
import { ResultsService } from '../results/results.service';

export function computeMood(o: MarketOverviewData | null): { mood: MarketMood; reason: string } {
  const nifty = o?.indices.find((i) => i.symbol === 'NIFTY');
  if (!o || !nifty) return { mood: 'UNKNOWN', reason: 'Waiting for market data' };
  const total = o.breadth.advances + o.breadth.declines + o.breadth.unchanged;
  const advShare = total > 0 ? o.breadth.advances / total : 0.5;
  const chg = nifty.changePercent;
  if (chg >= 0.3 && advShare > 0.5) return { mood: 'BULLISH', reason: `Nifty ${chg}% with ${Math.round(advShare * 100)}% of tracked stocks advancing` };
  if (chg <= -0.3 && advShare < 0.5) return { mood: 'BEARISH', reason: `Nifty ${chg}% with ${Math.round((1 - advShare) * 100)}% of tracked stocks falling or flat` };
  return { mood: 'SIDEWAYS', reason: `Nifty ${chg >= 0 ? '+' : ''}${chg}% with mixed breadth` };
}

export function buildPriorities(input: {
  portfolios: PortfolioDto[];
  mf: MfPortfolioDto;
  ipos: IpoDto[];
  upcomingResults: QuarterlyResultDto[];
  courses: AcademyCourseDto[];
}): PriorityItemDto[] {
  const items: PriorityItemDto[] = [];
  const holdingsCount = input.portfolios.reduce((a, p) => a + p.holdings.length, 0);
  const stale = input.portfolios.some((p) => p.pricesStale && p.holdings.length > 0);

  if (holdingsCount === 0) {
    items.push({ id: 'add-holdings', title: 'Add your stock holdings', detail: 'Track value, P&L and portfolio health.', route: '/portfolio', done: false });
  } else {
    items.push({ id: 'refresh-portfolio', title: stale ? 'Refresh outdated portfolio prices' : 'Portfolio prices are up to date', detail: stale ? 'Holdings were last priced more than a day ago.' : 'Prices refreshed within the last day.', route: '/portfolio', done: !stale });
  }

  if (input.mf.holdings.length === 0) {
    items.push({ id: 'add-funds', title: 'Add your mutual funds', detail: 'See MF score and red flags.', route: '/mutual-funds', done: false });
  } else {
    const n = input.mf.redFlags.length;
    items.push({ id: 'mf-flags', title: n > 0 ? `${n} red flag${n > 1 ? 's' : ''} in your mutual funds` : 'No red flags in your mutual funds', detail: n > 0 ? 'Review the flagged funds.' : `MF score ${input.mf.score}.`, route: '/mutual-funds', done: n === 0 });
  }

  const open = input.ipos.filter((i) => i.status === 'OPEN');
  if (open.length > 0) {
    items.push({ id: 'ipo-open', title: `${open.length} IPO${open.length > 1 ? 's' : ''} open now`, detail: `Earliest closing: ${open.map((i) => i.closeDate).sort()[0]}.`, route: '/ipo', done: false });
  }

  const next = input.upcomingResults[0];
  if (next) {
    const held = new Set(input.portfolios.flatMap((p) => p.holdings.map((h) => h.symbol)));
    const mine = input.upcomingResults.find((r) => held.has(r.symbol));
    const pick = mine ?? next;
    items.push({ id: 'results-soon', title: `${pick.symbol} reports on ${pick.resultDate}`, detail: mine ? 'You hold this stock.' : 'Next results on the calendar.', route: '/results', done: false });
  }

  const total = input.courses.reduce((a, c) => a + c.totalLessons, 0);
  const done = input.courses.reduce((a, c) => a + c.completedLessons, 0);
  if (total > 0) {
    items.push({ id: 'academy', title: done === total ? 'Academy completed' : 'Continue learning', detail: `${done}/${total} lessons done.`, route: '/academy', done: done === total });
  }
  return items;
}

@Injectable()
export class HomeService {
  constructor(
    private readonly market: MarketOverviewService,
    private readonly portfolios: PortfolioService,
    private readonly mf: MutualFundsService,
    private readonly ipos: IpoService,
    private readonly results: ResultsService,
    private readonly academy: AcademyService,
  ) {}

  async summary(userId: string): Promise<HomeSummaryDto> {
    const [overview, portfolios, mf, courses] = await Promise.all([
      this.market.getOverview().catch(() => null),
      this.portfolios.list(userId),
      this.mf.portfolio(userId),
      this.academy.courses(userId),
    ]);
    const { mood, reason } = computeMood(overview);
    const priorities = buildPriorities({
      portfolios,
      mf,
      ipos: this.ipos.list(),
      upcomingResults: this.results.list('UPCOMING'),
      courses,
    });
    const movers = overview ? [...overview.gainers, ...overview.losers] : [];
    return {
      mood,
      moodReason: reason,
      buzz: movers.map((m) => ({ ...m, direction: m.changePercent >= 0 ? ('UP' as const) : ('DOWN' as const) })),
      priorities,
      prioritiesCompletePercent: priorities.length ? Math.round((priorities.filter((p) => p.done).length / priorities.length) * 100) : 0,
      freshness: overview?.freshness ?? DataFreshness.STALE,
      source: overview?.source ?? 'UNAVAILABLE',
      timestamp: new Date().toISOString(),
    };
  }
}
