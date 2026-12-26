import { Inject, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { DataFreshness, InstrumentType } from '@atp/types';
import { Candle, CandleDocument } from '../database/schemas/candle.schema';
import { Instrument, InstrumentDocument } from '../database/schemas/instrument.schema';
import { MARKET_DATA_PROVIDER, MarketDataProvider, ProviderCandle, SourceLabel } from './market-data.provider';

const DAY_MS = 86_400_000;
/** Stored bars are "fresh" when there are most of the requested days and the newest bar is recent. */
const MIN_COVERAGE = 0.8;
const MAX_STALE_DAYS = 5;

export interface DailyBarsResult {
  bars: ProviderCandle[];
  source: string;
  label: SourceLabel;
  freshness: DataFreshness.HISTORICAL;
}

/**
 * Read-through cache for daily bars. Bars are stored in the Candle collection with the provider's
 * source, so Yahoo dev data and a licensed feed never mix (Phase 2, Task 2).
 */
@Injectable()
export class DailyCandlesService {
  constructor(
    @Inject(MARKET_DATA_PROVIDER) private readonly provider: MarketDataProvider,
    @InjectModel(Candle.name) private readonly candleModel: Model<CandleDocument>,
    @InjectModel(Instrument.name) private readonly instrumentModel: Model<InstrumentDocument>,
  ) {}

  async getDailyBars(symbol: string, days: number): Promise<DailyBarsResult> {
    const sym = symbol.toUpperCase().trim();
    const now = Date.now();
    const instrument = await this.instrumentModel.findOne({ exchange: 'NSE', symbol: sym, instrumentType: InstrumentType.EQUITY });
    const stored = instrument ? await this.readStored(instrument._id, days) : [];
    if (isFresh(stored, days, now)) return this.result(stored);

    // Calendar window wider than the trading-day count so holidays and weekends are covered.
    const from = new Date(now - Math.ceil(days * 1.6) * DAY_MS);
    const fetched = await this.provider.getCandles(sym, '1d', from, new Date(now));
    if (!fetched || fetched.length === 0) return this.result(stored);

    const owner = (instrument ?? (await this.instrumentModel.findOneAndUpdate(
      { exchange: 'NSE', symbol: sym, instrumentType: InstrumentType.EQUITY },
      { $setOnInsert: { name: sym, segment: 'EQ', lotSize: 1, tickSize: 0.05 } },
      { upsert: true, new: true },
    ))) as InstrumentDocument;
    const sorted = [...fetched].sort((a, b) => a.time.getTime() - b.time.getTime());
    await this.candleModel.bulkWrite(
      sorted.map((bar) => ({
        updateOne: {
          filter: { instrumentId: owner._id, interval: '1d', openTime: bar.time, source: this.provider.source },
          update: { $set: { open: bar.open, high: bar.high, low: bar.low, close: bar.close, volume: bar.volume, isClosed: true } },
          upsert: true,
        },
      })),
    );
    const refreshed = await this.readStored(owner._id, days);
    return this.result(refreshed.length > 0 ? refreshed : sorted);
  }

  private async readStored(instrumentId: Types.ObjectId, days: number): Promise<ProviderCandle[]> {
    const docs = await this.candleModel
      .find({ instrumentId, interval: '1d', source: this.provider.source })
      .sort({ openTime: -1 })
      .limit(days)
      .lean();
    return docs
      .map((d) => ({ time: new Date(d.openTime), open: d.open, high: d.high, low: d.low, close: d.close, volume: d.volume }))
      .sort((a, b) => a.time.getTime() - b.time.getTime());
  }

  private result(bars: ProviderCandle[]): DailyBarsResult {
    return { bars, source: this.provider.source, label: this.provider.label, freshness: DataFreshness.HISTORICAL };
  }
}

function isFresh(bars: ProviderCandle[], days: number, now: number): boolean {
  if (bars.length === 0) return false;
  if (bars.length < Math.floor(days * MIN_COVERAGE)) return false;
  return now - bars[bars.length - 1].time.getTime() <= MAX_STALE_DAYS * DAY_MS;
}
