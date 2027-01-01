import { indexDeskEntry, indexDeskLevels } from '@atp/types';

describe('index desk levels', () => {
  const desk = { stopPct: 20, targetPct: 50, trapStopPct: 30 };

  it('uses the trap stop for a wall reversal and the breakout stop for the rest', () => {
    expect(indexDeskLevels(100, 'SQUEEZE', desk)).toEqual({ stopLoss: 80, targetPrice: 150 });
    expect(indexDeskLevels(100, 'GAMMA', desk)).toEqual({ stopLoss: 80, targetPrice: 150 });
    expect(indexDeskLevels(100, 'TRAP', desk)).toEqual({ stopLoss: 70, targetPrice: 150 });
  });

  it('uses the breakout stop for a trap when no trap stop is set', () => {
    expect(indexDeskLevels(100, 'TRAP', { ...desk, trapStopPct: 0 }).stopLoss).toBe(80);
  });

  it('waits below the price with a limit, above it with a trigger, and buys now without one', () => {
    expect(indexDeskEntry(100, undefined)).toEqual({ orderType: 'MARKET', requestedPrice: 100 });
    expect(indexDeskEntry(100, 100)).toEqual({ orderType: 'MARKET', requestedPrice: 100 });
    expect(indexDeskEntry(100, 80)).toEqual({ orderType: 'LIMIT', requestedPrice: 80 });
    expect(indexDeskEntry(100, 120)).toEqual({ orderType: 'MARKET', requestedPrice: 120, triggerPrice: 120 });
  });
});
