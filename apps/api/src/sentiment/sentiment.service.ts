import { Inject, Injectable } from '@nestjs/common';
import { daysToExpiry, isLiveChain, SentimentDto } from '@atp/types';
import { MARKET_DATA_PROVIDER, MarketDataProvider } from '../market-data/market-data.provider';
import { MarketOverviewService } from '../market-overview/market-overview.service';
import { OptionsService } from '../options/options.service';
import { expiryDates } from '../paper-trading/derivatives';
import { scoreSentiment } from './sentiment-score';

const CACHE_MS = 30_000;
/** Long enough to reach the previous session across a long weekend. */
const LOOKBACK_MS = 6 * 86_400_000;

@Injectable()
export class SentimentService {
  private cached?: { at: number; data: SentimentDto };

  constructor(
    @Inject(MARKET_DATA_PROVIDER) private readonly marketData: MarketDataProvider,
    private readonly overview: MarketOverviewService,
    private readonly options: OptionsService,
  ) {}

  async sentiment(): Promise<SentimentDto> {
    if (this.cached && Date.now() - this.cached.at < CACHE_MS) return this.cached.data;
    const now = new Date();
    const market = await this.overview.getOverview().catch(() => null);
    const indices = await Promise.all(
      (['NIFTY', 'BANKNIFTY'] as const).map(async (underlying) => {
        const [bars, chain] = await Promise.all([
          this.marketData.getCandles(underlying, '5m', new Date(now.getTime() - LOOKBACK_MS), now).then((r) => r ?? []).catch(() => []),
          this.options.getLiveOrSimulatedChain(underlying).catch(() => null),
        ]);
        return scoreSentiment({
          underlying,
          bars,
          daysToExpiry: daysToExpiry(expiryDates(underlying, 'OPTION', now)[0], now),
          dayChangePct: market?.indices.find((i) => i.symbol === underlying)?.changePercent ?? null,
          pcr: isLiveChain(chain?.source) ? chain?.pcr ?? null : null,
          support: isLiveChain(chain?.source) ? chain?.analytics?.support[0] ?? null : null,
          resistance: isLiveChain(chain?.source) ? chain?.analytics?.resistance[0] ?? null : null,
          advances: market?.breadth.advances ?? 0,
          declines: market?.breadth.declines ?? 0,
        });
      }),
    );
    const data = { evaluatedAt: now.toISOString(), indices, advances: market?.breadth.advances ?? 0, declines: market?.breadth.declines ?? 0 };
    this.cached = { at: now.getTime(), data };
    return data;
  }
}
