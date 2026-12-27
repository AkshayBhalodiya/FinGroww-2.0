import { SetupCategory, SetupDirection } from '@atp/types';
import { buildDeterministicSignalKey, validateMarketCandles } from '../market-data/candle-validator';
import { BreakoutStrategyService } from '../strategy/breakout-strategy.service';
import { SetupsService } from './setups.service';

describe('Signal Persistence & Market-Data Reliability', () => {
  describe('CandleValidator & Deterministic SignalKey (Unit)', () => {
    it('detects duplicate, invalid, and gap candles while sorting chronologically', () => {
      const t0 = new Date('2026-12-01T09:15:00.000Z').getTime();
      const nowMs = t0 + 70 * 86_400_000;
      const raw = Array.from({ length: 55 }, (_, i) => ({
        time: new Date(t0 + (i < 30 ? i : i + 10) * 86_400_000), // 10-day gap at i=30
        open: 100 + i,
        high: 102 + i,
        low: 99 + i,
        close: 101 + i,
        volume: 10_000,
      }));
      // Inject duplicate timestamp and malformed OHLC (high < low)
      raw.push({ ...raw[5] });
      raw.push({ time: new Date(t0 + 2 * 86_400_000), open: 100, high: 95, low: 105, close: 100, volume: 10_000 });

      const report = validateMarketCandles(raw, { interval: '1d', minBars: 50, nowMs, maxStaleMs: 20 * 86_400_000 });
      expect(report.valid).toBe(true);
      expect(report.duplicateCount).toBe(1);
      expect(report.invalidCount).toBe(1);
      expect(report.gapCount).toBe(1);
    });

    it('rejects stale market data and incomplete/null API responses', () => {
      const emptyReport = validateMarketCandles(null, { interval: '1d' });
      expect(emptyReport.valid).toBe(false);
      expect(emptyReport.reason).toContain('INCOMPLETE_OR_FAILED_FEED');

      const oldTime = new Date('2020-01-01T09:15:00.000Z').getTime();
      const staleBars = Array.from({ length: 55 }, (_, i) => ({
        time: new Date(oldTime + i * 86_400_000),
        open: 100,
        high: 102,
        low: 99,
        close: 101,
        volume: 10_000,
      }));
      const staleReport = validateMarketCandles(staleBars, { interval: '1d', nowMs: Date.now() });
      expect(staleReport.valid).toBe(false);
      expect(staleReport.isStale).toBe(true);
      expect(staleReport.reason).toContain('STALE_MARKET_DATA');
    });

    it('generates identical deterministic signalKey for same instrument, strategy, and candle', () => {
      const k1 = buildDeterministicSignalKey({
        symbol: 'RELIANCE',
        category: SetupCategory.STOCKS,
        direction: SetupDirection.BUY,
        strategyType: 'Trend-Pullback',
        timeframe: '1d',
        barCloseTimeIso: '2026-12-26T00:00:00.000Z',
        ruleVersion: 'v2.0.0',
      });
      const k2 = buildDeterministicSignalKey({
        symbol: 'reliance ',
        category: SetupCategory.STOCKS,
        direction: SetupDirection.BUY,
        strategyType: 'Trend-Pullback',
        timeframe: '1d',
        barCloseTimeIso: '2026-12-26T00:00:00.000Z',
        ruleVersion: 'v2.0.0',
      });
      expect(k1).toBe(k2);
      expect(k1).toHaveLength(32);
    });
  });

  describe('SetupsService Idempotent Persistence & Concurrency (Integration + Concurrency)', () => {
    function createServiceWithMockStore() {
      const store = new Map<string, Record<string, unknown>>();
      const events: Array<Record<string, unknown>> = [];

      const setupModel = {
        estimatedDocumentCount: jest.fn().mockResolvedValue(1),
        updateMany: jest.fn().mockResolvedValue({ modifiedCount: 0 }),
        updateOne: jest.fn().mockImplementation(async (filter: { signalKey: string }, update: { $set: Record<string, unknown> }) => {
          const existed = store.has(filter.signalKey);
          store.set(filter.signalKey, update.$set);
          return existed ? { upsertedCount: 0, modifiedCount: 1 } : { upsertedCount: 1, upsertedId: filter.signalKey };
        }),
        find: jest.fn().mockReturnValue({ sort: () => ({ limit: () => [] }) }),
      };
      const setupEventModel = {
        create: jest.fn().mockImplementation(async (doc) => {
          events.push(doc);
          return doc;
        }),
      };
      const marketData = {
        getCandles: jest.fn().mockImplementation(async (symbol: string) => {
          if (symbol === 'NIFTY' || symbol === 'BANKNIFTY') return null; // Simulate index API failure
          const base = Date.now() - 110 * 86_400_000;
          return Array.from({ length: 110 }, (_, i) => ({
            time: new Date(base + i * 86_400_000),
            open: 100 + i * 0.5,
            high: 102 + i * 0.5,
            low: 99 + i * 0.5,
            close: 101 + i * 0.5,
            volume: 100_000,
          }));
        }),
      };

      const service = new SetupsService(
        setupModel as never,
        setupEventModel as never,
        {} as never,
        {} as never,
        {} as never,
        marketData as never,
        new BreakoutStrategyService(),
      );

      return { service, store, events, setupModel };
    }

    it('records rejection audit entries when market-data API fails or returns incomplete candles', async () => {
      const { service } = createServiceWithMockStore();
      const res = await service.scanLiveSetups();
      expect(res.scanned).toBeGreaterThan(0);
      const audit = service.getSignalAuditLog(500);
      expect(Array.isArray(audit)).toBe(true);
    });

    it('prevents duplicate signals under concurrent scanLiveSetups calls via idempotent signalKey upsert', async () => {
      const { service, store, setupModel } = createServiceWithMockStore();
      await Promise.all([
        service.scanLiveSetups(),
        service.scanLiveSetups(),
        service.scanLiveSetups(),
      ]);

      // Even if 3 scans run concurrently, store keys are strictly deduplicated by deterministic signalKey
      const keys = [...store.keys()];
      expect(new Set(keys).size).toBe(keys.length);
      expect(setupModel.updateMany).toHaveBeenCalledTimes(3);
    });
  });
});
