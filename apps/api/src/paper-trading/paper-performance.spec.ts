import { PerformanceFill, summarisePerformance } from './paper-performance';

const fill = (side: 'BUY' | 'SELL', price: number, quantity: number, extra: Partial<PerformanceFill> = {}): PerformanceFill => ({
  symbol: 'TCS',
  side,
  price,
  quantity,
  charges: 0,
  filledAt: '2026-01-01T10:00:00.000Z',
  ...extra,
});

describe('summarisePerformance', () => {
  it('returns zeros when nothing has been closed', () => {
    const r = summarisePerformance([fill('BUY', 100, 10)], 100000);
    expect(r.overall).toMatchObject({ trades: 0, winRate: 0, netPnl: 0, profitFactor: null });
    expect(r.equityCurve).toEqual([]);
    expect(r.maxDrawdown).toBe(0);
  });

  it('counts charges from both sides, sharing buy charges across partial exits', () => {
    const r = summarisePerformance(
      [fill('BUY', 100, 10, { charges: 10 }), fill('SELL', 110, 5, { charges: 2 }), fill('SELL', 90, 5, { charges: 2 })],
      100000,
    );
    // 5 x 10 - 2 - 5 = 43, then 5 x -10 - 2 - 5 = -57
    expect(r.equityCurve.map((p) => p.netPnl)).toEqual([43, -14]);
    expect(r.overall).toMatchObject({ trades: 2, wins: 1, losses: 1, winRate: 50, netPnl: -14, avgWin: 43, avgLoss: -57, charges: 14 });
    expect(r.overall.profitFactor).toBeCloseTo(0.75, 2);
    expect(r.overall.expectancy).toBe(-7);
    expect(r.maxDrawdown).toBe(57);
    expect(r.maxDrawdownPercent).toBe(0.06);
  });

  it('keeps the strategy of the entry that opened the position and labels the instrument', () => {
    const r = summarisePerformance(
      [
        fill('BUY', 100, 1, { origin: 'AUTO', strategy: 'Breakout' }),
        fill('SELL', 120, 1, { exitReason: 'AI_TARGET_BOOKED' }),
        fill('BUY', 50, 65, { symbol: 'NIFTY-20261229-25000-CE', origin: 'MANUAL' }),
        fill('SELL', 40, 65, { symbol: 'NIFTY-20261229-25000-CE', exitReason: 'MANUAL_CLOSE' }),
      ],
      100000,
    );
    expect(r.byStrategy.map((g) => [g.key, g.netPnl])).toEqual([['Breakout', 20], ['Manual', -650]]);
    expect(r.byOrigin.map((g) => g.key).sort()).toEqual(['Auto-trade', 'Manual']);
    expect(r.byInstrument.map((g) => g.key).sort()).toEqual(['Index option', 'Stock']);
    expect(r.byExit.map((g) => g.key).sort()).toEqual(['Closed by you', 'Target booked']);
  });
});

describe('closed trade rows', () => {
  it('lists each exit with its share of the entry, when it was opened and what it earned', () => {
    const r = summarisePerformance(
      [
        fill('BUY', 100, 10, { charges: 10, filledAt: '2026-01-01T04:00:00.000Z' }),
        fill('SELL', 110, 5, { charges: 2, filledAt: '2026-01-01T05:00:00.000Z' }),
        fill('SELL', 90, 5, { charges: 2, filledAt: '2026-01-01T06:00:00.000Z' }),
      ],
      100000,
    );
    expect(r.trades).toHaveLength(2);
    expect(r.trades[0]).toMatchObject({
      symbol: 'TCS',
      quantity: 5,
      entryPrice: 100,
      exitPrice: 110,
      invested: 500,
      charges: 7,
      grossPnl: 50,
      netPnl: 43,
      openedAt: '2026-01-01T04:00:00.000Z',
      closedAt: '2026-01-01T05:00:00.000Z',
      origin: 'Manual',
      exit: 'Sold by you',
    });
    expect(r.trades[1]).toMatchObject({ charges: 7, netPnl: -57 });
  });

  it('shows the stop-loss and target of the last buy on the closed trade', () => {
    const r = summarisePerformance(
      [
        fill('BUY', 100, 1, { stopLoss: 90, targetPrice: 130 }),
        fill('BUY', 100, 1, { stopLoss: 95 }),
        fill('SELL', 120, 2),
      ],
      100000,
    );
    expect(r.trades[0]).toMatchObject({ stopLoss: 95, targetPrice: undefined });
  });
});
