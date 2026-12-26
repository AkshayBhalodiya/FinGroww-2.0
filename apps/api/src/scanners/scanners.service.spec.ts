import { DataFreshness, LogicalOperator, UserRole } from '@atp/types';
import { ScannersService } from './scanners.service';

describe('ScannersService', () => {
  const service = new ScannersService({} as never, {} as never);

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

  it('labels preset results from the curated snapshot SIMULATED, not DELAYED', () => {
    expect(service.runPreset('daily-watchlist', UserRole.PREMIUM).freshness).toBe(DataFreshness.SIMULATED);
  });

  it('lists 10 presets, locking premium ones for FREE users only', () => {
    const free = service.listPresets(UserRole.FREE);
    expect(free).toHaveLength(10);
    expect(free.filter((p) => p.tier === 'FREE').every((p) => !p.locked)).toBe(true);
    expect(free.filter((p) => p.tier === 'PREMIUM').every((p) => p.locked)).toBe(true);
    expect(service.listPresets(UserRole.PREMIUM).some((p) => p.locked)).toBe(false);
  });

  it('runs a free preset, blocks a premium one for FREE users, 404s unknown ids', () => {
    const run = service.runPreset('high-dividend-yield', UserRole.FREE);
    expect(run.results.length).toBeGreaterThan(0);
    expect(run.results.length).toBe(run.screener.stockCount);
    expect(run.source).toBe('CURATED_MVP_FEED');
    expect(() => service.runPreset('breakout', UserRole.FREE)).toThrow();
    expect(service.runPreset('breakout', UserRole.PRO).results.every((r) => r.metric.startsWith('Above'))).toBe(true);
    expect(() => service.runPreset('nope', UserRole.PRO)).toThrow();
  });
});
