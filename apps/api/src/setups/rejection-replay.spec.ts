import { buildRejectionReport, replayRejection, type RejectionRecord } from './rejection-replay';

const base: RejectionRecord = {
  symbol: 'TCS',
  service: 'SWING',
  gate: 'RSI',
  reason: 'RSI too high',
  direction: 'BUY',
  entry: 100,
  stop: 90,
  target: 120,
  // 11:00 IST on 2026-03-02
  rejectedAt: new Date('2026-03-02T05:30:00Z'),
};
const day = (d: number, open: number, high: number, low: number, close: number) => ({
  time: new Date(Date.UTC(2026, 2, d, 3, 45)),
  open,
  high,
  low,
  close,
});

describe('replayRejection', () => {
  it('calls it a saved loss when the stop is reached first', () => {
    expect(replayRejection(base, [day(3, 100, 105, 89, 95), day(4, 95, 130, 95, 128)])).toMatchObject({
      verdict: 'SAVED_LOSS',
      r: -1,
      exit: 90,
    });
  });

  it('calls it a missed winner when the target is reached first', () => {
    expect(replayRejection(base, [day(3, 101, 121, 99, 119)])).toMatchObject({ verdict: 'MISSED_WINNER', r: 2, exit: 120 });
  });

  it('counts a bar that touches both levels as the stop', () => {
    expect(replayRejection(base, [day(3, 100, 125, 85, 100)]).verdict).toBe('SAVED_LOSS');
  });

  it('exits at the open when price gaps past a level', () => {
    expect(replayRejection(base, [day(3, 80, 85, 75, 82)])).toMatchObject({ verdict: 'SAVED_LOSS', r: -2, exit: 80 });
  });

  it('ignores the bar of the rejection day itself', () => {
    expect(replayRejection(base, [day(2, 100, 130, 80, 100)]).verdict).toBe('NO_DATA');
  });

  it('mirrors the levels for a sell', () => {
    const sell = { ...base, direction: 'SELL' as const, stop: 110, target: 80 };
    expect(replayRejection(sell, [day(3, 100, 101, 79, 85)])).toMatchObject({ verdict: 'MISSED_WINNER', r: 2 });
  });

  it('stays pending with the running R while neither level is hit', () => {
    expect(replayRejection(base, [day(3, 100, 108, 96, 105)])).toMatchObject({ verdict: 'PENDING', r: 0.5 });
  });

  it('turns neutral after 20 sessions without a level', () => {
    const bars = Array.from({ length: 25 }, (_, i) => day(3 + i, 100, 108, 96, i === 19 ? 95 : 105));
    expect(replayRejection(base, bars)).toMatchObject({ verdict: 'NEUTRAL', r: -0.5 });
  });

  it('has no data when the levels cannot describe a trade', () => {
    expect(replayRejection({ ...base, stop: 100 }, [day(3, 100, 130, 80, 100)]).verdict).toBe('NO_DATA');
  });
});

describe('buildRejectionReport', () => {
  const rows = [
    { ...base, verdict: 'SAVED_LOSS' as const, r: -1, exit: 90, exitAt: null },
    { ...base, symbol: 'INFY', gate: 'ATR', verdict: 'MISSED_WINNER' as const, r: 2, exit: 120, exitAt: null },
    { ...base, symbol: 'SBIN', service: 'POSITIONAL' as const, verdict: 'PENDING' as const, r: 0.5, exit: 105, exitAt: null },
  ];

  it('scores only decided rejections', () => {
    expect(buildRejectionReport(rows).summary).toEqual({
      total: 3, savedLoss: 1, missedWinner: 1, neutral: 0, pending: 1, noData: 0,
      accuracyPercent: 50, savedR: 1, missedR: 2, netR: 1,
    });
  });

  it('breaks the same numbers down by service, gate and day', () => {
    const report = buildRejectionReport(rows);
    expect(report.byService.map((g) => [g.name, g.total])).toEqual([['SWING', 2], ['POSITIONAL', 1]]);
    expect(report.byGate.find((g) => g.name === 'ATR')).toMatchObject({ missedWinner: 1, netR: 2 });
    expect(report.byDay.map((g) => g.name)).toEqual(['2026-03-02']);
  });

  it('has no accuracy until something is decided', () => {
    expect(buildRejectionReport([rows[2]]).summary.accuracyPercent).toBeNull();
  });
});
