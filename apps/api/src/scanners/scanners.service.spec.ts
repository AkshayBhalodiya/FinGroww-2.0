import { DataFreshness, LogicalOperator, UserRole } from '@atp/types';
import { ScannersService } from './scanners.service';
import { UNIVERSE } from './preset-screeners';
import { ProviderCandle } from '../market-data/market-data.provider';

describe('ScannersService', () => {
  const dailyBars = jest.fn();
  const daily = { getDailyBars: dailyBars };
  const service = new ScannersService({} as never, {} as never, daily as never);

  /** 20 bars: 19 prior bars with high 100, then a last bar closing at 101 on the given volume. */
  function breakoutSeries(lastVolume: number): ProviderCandle[] {
    const start = Date.UTC(2026, 0, 1);
    const specs = [
      ...Array.from({ length: 19 }, () => ({ close: 95, high: 100, low: 90, volume: 1000 })),
      { close: 101, high: 101, low: 99, volume: lastVolume },
    ];
    return specs.map((s, i) => ({ time: new Date(start + i * 86400000), open: s.close, high: s.high, low: s.low, close: s.close, volume: s.volume }));
  }

  beforeEach(() => {
    dailyBars.mockReset();
  });

  const snapshot = [
    { symbol: 'A', lastPrice: 100, changePercent: 2.0, rsi14: 65, volumeRatio: 1.8 },
    { symbol: 'B', lastPrice: 200, changePercent: -1.0, rsi14: 45, volumeRatio: 2.1 },
    { symbol: 'C', lastPrice: 300, changePercent: 1.5, rsi14: 62, volumeRatio: 0.9 },
  ];

  it('evaluates AND conditions repeatably on fixed snapshot', () => {
    const res1 = service.evaluateConditions(snapshot, LogicalOperator.AND, [
      { field: 'rsi14', op: 'GTE', value: 60 },
      { field: 'volumeRatio', op: 'GTE', value: 1.5 },
    ]);
    const res2 = service.evaluateConditions(snapshot, LogicalOperator.AND, [
      { field: 'rsi14', op: 'GTE', value: 60 },
      { field: 'volumeRatio', op: 'GTE', value: 1.5 },
    ]);

    expect(res1.map((r) => r.symbol)).toEqual(['A']);
    expect(res2).toEqual(res1);
  });

  it('evaluates OR conditions', () => {
    const res = service.evaluateConditions(snapshot, LogicalOperator.OR, [
      { field: 'rsi14', op: 'GTE', value: 60 },
      { field: 'volumeRatio', op: 'GTE', value: 2.0 },
    ]);
    expect(res.map((r) => r.symbol)).toEqual(['A', 'B', 'C']);
  });

  it('labels daily preset results HISTORICAL with the provider label', async () => {
    dailyBars.mockResolvedValue({ bars: breakoutSeries(1600), source: 'YAHOO_DEV', label: 'DEVELOPMENT', freshness: DataFreshness.HISTORICAL });
    const run = await service.runPreset('daily-watchlist', UserRole.PREMIUM);
    expect(run.freshness).toBe(DataFreshness.HISTORICAL);
    expect(run.label).toBe('DEVELOPMENT');
  });

  it('lists the five fundamental presets as unavailable with a reason', () => {
    const unavailable = service.listPresets(UserRole.PREMIUM).filter((p) => !p.available);
    expect(unavailable.map((p) => p.id).sort()).toEqual(['blue-chips', 'high-dividend-yield', 'monopoly', 'multibagger', 'value-investing'].sort());
    expect(unavailable.every((p) => p.reason === 'FUNDAMENTALS_NOT_CONNECTED')).toBe(true);
  });

  it('returns no rows and no numbers for an unavailable fundamental preset', async () => {
    const run = await service.runPreset('value-investing', UserRole.PREMIUM);
    expect(run.screener.available).toBe(false);
    expect(run.results).toEqual([]);
    expect(dailyBars).not.toHaveBeenCalled();
  });

  it('matches the daily breakout preset only with volume at least 1.5x and counts skipped symbols', async () => {
    dailyBars.mockResolvedValueOnce({ bars: breakoutSeries(1600), source: 'YAHOO_DEV', label: 'DEVELOPMENT', freshness: DataFreshness.HISTORICAL });
    dailyBars.mockResolvedValue({ bars: breakoutSeries(1600), source: 'YAHOO_DEV', label: 'DEVELOPMENT', freshness: DataFreshness.HISTORICAL });
    const hit = await service.runPreset('breakout', UserRole.PREMIUM);
    expect(hit.results.length).toBe(UNIVERSE.length);
    expect(hit.results[0].metric).toContain('1.6');

    dailyBars.mockResolvedValue({ bars: breakoutSeries(1200), source: 'YAHOO_DEV', label: 'DEVELOPMENT', freshness: DataFreshness.HISTORICAL });
    const miss = await service.runPreset('breakout', UserRole.PREMIUM);
    expect(miss.results).toEqual([]);
  });

  it('counts a symbol with no bars as skipped instead of failing', async () => {
    dailyBars.mockResolvedValue({ bars: [], source: 'YAHOO_DEV', label: 'DEVELOPMENT', freshness: DataFreshness.HISTORICAL });
    const run = await service.runPreset('breakout', UserRole.PREMIUM);
    expect(run.skipped).toBe(UNIVERSE.length);
    expect(run.results).toEqual([]);
  });

  it('lists 10 presets, locking premium ones for FREE users only', () => {
    const free = service.listPresets(UserRole.FREE);
    expect(free).toHaveLength(10);
    expect(free.filter((p) => p.tier === 'FREE').every((p) => !p.locked)).toBe(true);
    expect(free.filter((p) => p.tier === 'PREMIUM').every((p) => p.locked)).toBe(true);
    expect(service.listPresets(UserRole.PREMIUM).some((p) => p.locked)).toBe(false);
  });

  it('runs a FREE daily preset for FREE users, blocks PREMIUM presets, 404s unknown ids', async () => {
    dailyBars.mockResolvedValue({ bars: breakoutSeries(1600), source: 'YAHOO_DEV', label: 'DEVELOPMENT', freshness: DataFreshness.HISTORICAL });
    const run = await service.runPreset('52w-low', UserRole.FREE);
    expect(run.screener.available).toBe(true);
    expect(run.source).toBe('YAHOO_DEV');
    await expect(service.runPreset('breakout', UserRole.FREE)).rejects.toThrow();
    await expect(service.runPreset('nope', UserRole.PRO)).rejects.toThrow();
  });
});
