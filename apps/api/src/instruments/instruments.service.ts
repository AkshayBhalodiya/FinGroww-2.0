import { BadRequestException, Inject, Injectable, NotFoundException, OnModuleInit, Optional } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { DailyCandlesService } from '../market-data/daily-candles.service';
import { MARKET_DATA_PROVIDER, MarketDataProvider } from '../market-data/market-data.provider';
import { computeLevels, LevelsResult } from './levels';
import { Model, Types } from 'mongoose';
import {
  CandleInterval,
  DataFreshness,
  InstrumentItem,
  InstrumentType,
  MarketCandleDto,
  OptionType,
} from '@atp/types';
import { Instrument, InstrumentDocument } from '../database/schemas/instrument.schema';
import { Candle, CandleDocument } from '../database/schemas/candle.schema';
import {
  CANDLE_INTERVAL_MS,
  DEFAULT_CANDLE_COUNT,
  generateSyntheticCandles,
  MAX_CANDLE_COUNT,
  SYNTHETIC_CANDLE_SOURCE,
} from './synthetic-candles';

function isCandleInterval(value: string): value is CandleInterval {
  return Object.values(CandleInterval).some((interval) => interval === value);
}

@Injectable()
export class InstrumentsService implements OnModuleInit {
  constructor(
    @InjectModel(Instrument.name) private readonly instrumentModel: Model<InstrumentDocument>,
    @InjectModel(Candle.name) private readonly candleModel: Model<CandleDocument>,
    private readonly daily: DailyCandlesService,
    @Optional() @Inject(MARKET_DATA_PROVIDER) private readonly marketData?: MarketDataProvider,
  ) {}

  async getQuote(symbol: string) {
    const clean = symbol.toUpperCase().trim();
    if (!clean) {
      throw new BadRequestException({ code: 'INVALID_SYMBOL', message: 'Symbol is required' });
    }
    const quote = await this.marketData?.getQuote(clean);
    if (!quote) {
      throw new NotFoundException({ code: 'QUOTE_UNAVAILABLE', message: `No live/dev quote available for ${clean}` });
    }
    return {
      symbol: quote.symbol,
      price: quote.price,
      asOf: quote.asOf.toISOString(),
      source: quote.source,
      label: quote.label,
    };
  }

  /** Daily pivot levels for one instrument, from stored daily bars (Phase 2, Task 5). */
  async getLevels(instrumentId: string): Promise<LevelsResult & { symbol: string; source: string; label: string }> {
    const instrument = await this.getById(instrumentId);
    const daily = await this.daily.getDailyBars(instrument.symbol, 60);
    return { ...computeLevels(daily.bars), symbol: instrument.symbol, source: daily.source, label: daily.label };
  }

  async onModuleInit(): Promise<void> {
    const count = await this.instrumentModel.estimatedDocumentCount();
    if (count > 0) return;

    await this.instrumentModel.insertMany([
      { exchange: 'NSE', symbol: 'NIFTY', name: 'Nifty 50 Index', segment: 'INDICES', instrumentType: InstrumentType.INDEX, lotSize: 75, tickSize: 0.05 },
      { exchange: 'NSE', symbol: 'BANKNIFTY', name: 'Nifty Bank Index', segment: 'INDICES', instrumentType: InstrumentType.INDEX, lotSize: 30, tickSize: 0.05 },
      { exchange: 'NSE', symbol: 'RELIANCE', name: 'Reliance Industries Ltd', segment: 'EQ', instrumentType: InstrumentType.EQUITY, lotSize: 1, tickSize: 0.05 },
      { exchange: 'NSE', symbol: 'TCS', name: 'Tata Consultancy Services Ltd', segment: 'EQ', instrumentType: InstrumentType.EQUITY, lotSize: 1, tickSize: 0.05 },
      { exchange: 'NSE', symbol: 'HDFCBANK', name: 'HDFC Bank Ltd', segment: 'EQ', instrumentType: InstrumentType.EQUITY, lotSize: 1, tickSize: 0.05 },
      { exchange: 'NSE', symbol: 'INFY', name: 'Infosys Ltd', segment: 'EQ', instrumentType: InstrumentType.EQUITY, lotSize: 1, tickSize: 0.05 },
      { exchange: 'NSE', symbol: 'ICICIBANK', name: 'ICICI Bank Ltd', segment: 'EQ', instrumentType: InstrumentType.EQUITY, lotSize: 1, tickSize: 0.05 },
      { exchange: 'NSE', symbol: 'SBIN', name: 'State Bank of India', segment: 'EQ', instrumentType: InstrumentType.EQUITY, lotSize: 1, tickSize: 0.05 },
      { exchange: 'NSE', symbol: 'BHARTIARTL', name: 'Bharti Airtel Ltd', segment: 'EQ', instrumentType: InstrumentType.EQUITY, lotSize: 1, tickSize: 0.05 },
      { exchange: 'NSE', symbol: 'ITC', name: 'ITC Ltd', segment: 'EQ', instrumentType: InstrumentType.EQUITY, lotSize: 1, tickSize: 0.05 },
      { exchange: 'NSE', symbol: 'LT', name: 'Larsen & Toubro Ltd', segment: 'EQ', instrumentType: InstrumentType.EQUITY, lotSize: 1, tickSize: 0.05 },
      { exchange: 'NSE', symbol: 'AXISBANK', name: 'Axis Bank Ltd', segment: 'EQ', instrumentType: InstrumentType.EQUITY, lotSize: 1, tickSize: 0.05 },
      { exchange: 'NSE', symbol: 'KOTAKBANK', name: 'Kotak Mahindra Bank Ltd', segment: 'EQ', instrumentType: InstrumentType.EQUITY, lotSize: 1, tickSize: 0.05 },
      { exchange: 'NSE', symbol: 'MARUTI', name: 'Maruti Suzuki India Ltd', segment: 'EQ', instrumentType: InstrumentType.EQUITY, lotSize: 1, tickSize: 0.05 },
      { exchange: 'NSE', symbol: 'SUNPHARMA', name: 'Sun Pharmaceutical Industries Ltd', segment: 'EQ', instrumentType: InstrumentType.EQUITY, lotSize: 1, tickSize: 0.05 },
      { exchange: 'NSE', symbol: 'TITAN', name: 'Titan Company Ltd', segment: 'EQ', instrumentType: InstrumentType.EQUITY, lotSize: 1, tickSize: 0.05 },
      { exchange: 'NSE', symbol: 'BAJFINANCE', name: 'Bajaj Finance Ltd', segment: 'EQ', instrumentType: InstrumentType.EQUITY, lotSize: 1, tickSize: 0.05 },
      { exchange: 'NSE', symbol: 'WIPRO', name: 'Wipro Ltd', segment: 'EQ', instrumentType: InstrumentType.EQUITY, lotSize: 1, tickSize: 0.05 },
      { exchange: 'NSE', symbol: 'HCLTECH', name: 'HCL Technologies Ltd', segment: 'EQ', instrumentType: InstrumentType.EQUITY, lotSize: 1, tickSize: 0.05 },
      { exchange: 'NSE', symbol: 'TATAMOTORS', name: 'Tata Motors Ltd', segment: 'EQ', instrumentType: InstrumentType.EQUITY, lotSize: 1, tickSize: 0.05 },
      { exchange: 'NFO', symbol: 'NIFTY 24500 CE', name: 'NIFTY Weekly 24500 CE', segment: 'F&O', instrumentType: InstrumentType.OPTIDX, lotSize: 75, tickSize: 0.05, strike: 24500, optionType: OptionType.CE, expiry: '2026-12-31' },
      { exchange: 'NFO', symbol: 'BANKNIFTY 52000 PE', name: 'BANKNIFTY Weekly 52000 PE', segment: 'F&O', instrumentType: InstrumentType.OPTIDX, lotSize: 30, tickSize: 0.05, strike: 52000, optionType: OptionType.PE, expiry: '2026-12-31' },
    ]);
  }

  async search(query: string): Promise<InstrumentItem[]> {
    const trimmed = query.trim();
    const filter = trimmed
      ? {
          $or: [
            { symbol: { $regex: trimmed, $options: 'i' } },
            { name: { $regex: trimmed, $options: 'i' } },
          ],
        }
      : {};

    const docs = await this.instrumentModel.find(filter).limit(25).sort({ symbol: 1 });
    return docs.map((d) => this.toItem(d));
  }

  async getById(id: string): Promise<InstrumentItem> {
    if (!Types.ObjectId.isValid(id)) {
      throw new NotFoundException({ code: 'INSTRUMENT_NOT_FOUND', message: 'Instrument not found' });
    }
    const doc = await this.instrumentModel.findById(id);
    if (!doc) {
      throw new NotFoundException({ code: 'INSTRUMENT_NOT_FOUND', message: 'Instrument not found' });
    }
    return this.toItem(doc);
  }

  async getCandles(
    instrumentId: string,
    intervalInput: string = CandleInterval.M15,
    fromInput?: string,
    toInput?: string,
  ): Promise<{
    instrument: InstrumentItem;
    interval: CandleInterval;
    candles: MarketCandleDto[];
    freshness: DataFreshness;
    label: 'DEVELOPMENT' | 'SIMULATED';
    source: string;
    from: string;
    to: string;
  }> {
    const instrument = await this.getById(instrumentId);
    if (!isCandleInterval(intervalInput)) {
      throw new BadRequestException({ code: 'INVALID_CANDLE_INTERVAL', message: 'Unsupported candle interval' });
    }
    const interval = intervalInput;
    const intervalMs = CANDLE_INTERVAL_MS[interval];
    if ((fromInput !== undefined && toInput === undefined) || (fromInput === undefined && toInput !== undefined)) {
      throw new BadRequestException({
        code: 'INVALID_CANDLE_RANGE',
        message: 'from and to must be supplied together',
      });
    }

    const now = Date.now();
    let from: Date;
    let to: Date;
    if (fromInput !== undefined && toInput !== undefined) {
      from = new Date(fromInput);
      to = new Date(toInput);
      if (
        !/([zZ]|[+-]\d{2}:\d{2})$/.test(fromInput) ||
        !/([zZ]|[+-]\d{2}:\d{2})$/.test(toInput)
      ) {
        throw new BadRequestException({
          code: 'INVALID_CANDLE_RANGE',
          message: 'from and to must include an explicit timezone',
        });
      }
    } else {
      to = new Date(Math.floor(now / intervalMs) * intervalMs);
      from = new Date(to.getTime() - DEFAULT_CANDLE_COUNT * intervalMs);
    }
    if (
      !Number.isFinite(from.getTime()) ||
      !Number.isFinite(to.getTime()) ||
      from.getTime() < 0 ||
      from >= to
    ) {
      throw new BadRequestException({
        code: 'INVALID_CANDLE_RANGE',
        message: 'Candle range must contain valid UTC dates with from before to',
      });
    }
    if (to.getTime() > Math.floor(now / intervalMs) * intervalMs) {
      throw new BadRequestException({
        code: 'CANDLE_RANGE_IN_FUTURE',
        message: 'Candle range cannot include unclosed future bars',
      });
    }

    const count = Math.max(
      0,
      (Math.floor(to.getTime() / intervalMs) - Math.ceil(from.getTime() / intervalMs)),
    );
    if (count > MAX_CANDLE_COUNT) {
      throw new BadRequestException({
        code: 'CANDLE_RANGE_TOO_LARGE',
        message: `At most ${MAX_CANDLE_COUNT} candles may be requested`,
      });
    }

    const intervalMap: Partial<Record<CandleInterval, '1m' | '5m' | '15m' | '1h' | '1d'>> = {
      [CandleInterval.M1]: '1m',
      [CandleInterval.M5]: '5m',
      [CandleInterval.M15]: '15m',
      [CandleInterval.H1]: '1h',
      [CandleInterval.D1]: '1d',
    };
    const providerInterval = intervalMap[interval];
    if (
      providerInterval &&
      (instrument.instrumentType === InstrumentType.EQUITY || instrument.instrumentType === InstrumentType.INDEX) &&
      this.marketData
    ) {
      const realBars = await this.marketData.getCandles(instrument.symbol, providerInterval, from, to);
      if (realBars && realBars.length > 0) {
        const candles: MarketCandleDto[] = realBars.map((bar) => ({
          instrumentId: instrument.id,
          symbol: instrument.symbol,
          interval,
          openTime: bar.time.toISOString(),
          open: bar.open,
          high: bar.high,
          low: bar.low,
          close: bar.close,
          volume: bar.volume,
          source: this.marketData!.source,
          isClosed: true,
        }));
        return {
          instrument,
          interval,
          candles,
          freshness: DataFreshness.DELAYED,
          label: this.marketData.label,
          source: this.marketData.source,
          from: from.toISOString(),
          to: to.toISOString(),
        };
      }
    }

    const candles = generateSyntheticCandles(
      instrument.id,
      instrument.symbol,
      interval,
      from,
      to,
    );
    if (candles.length > 0) {
      await this.candleModel.bulkWrite(
        candles.map((candle) => ({
          updateOne: {
            filter: {
              instrumentId: new Types.ObjectId(instrument.id),
              interval: candle.interval,
              openTime: new Date(candle.openTime),
              source: candle.source,
            },
            update: {
              $setOnInsert: {
                ...candle,
                instrumentId: new Types.ObjectId(instrument.id),
                openTime: new Date(candle.openTime),
              },
            },
            upsert: true,
          },
        })),
      );
    }

    return {
      instrument,
      interval,
      candles,
      freshness: DataFreshness.SIMULATED,
      label: 'SIMULATED',
      source: SYNTHETIC_CANDLE_SOURCE,
      from: from.toISOString(),
      to: to.toISOString(),
    };
  }

  private toItem(d: InstrumentDocument): InstrumentItem {
    return {
      id: d._id.toString(),
      exchange: d.exchange,
      symbol: d.symbol,
      name: d.name,
      segment: d.segment,
      instrumentType: d.instrumentType,
      lotSize: d.lotSize,
      tickSize: d.tickSize,
      expiry: d.expiry,
      strike: d.strike,
      optionType: d.optionType,
    };
  }
}
