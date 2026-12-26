import { evaluateExit, ExitParams, OpenPosition } from './exit-rules';

const params: ExitParams = { breakevenAtProgress: 0.45, lockAtProgress: 0.9, lockFraction: 0.7, maxHoldMinutes: 600 };
// Entry 100, stop 98, target 104 (2R)
const pos = (over: Partial<OpenPosition> = {}): OpenPosition => ({
  entry: 100, stop: 98, target: 104, openedAt: new Date('2026-11-02T04:30:00.000Z'), highestSinceEntry: 100, ...over,
});
// 15:14 IST and 15:15 IST on 2026-11-02
const at1514 = new Date('2026-11-02T09:44:00.000Z');
const at1515 = new Date('2026-11-02T09:45:00.000Z');

describe('evaluateExit', () => {
  it('15:15 IST with no level hit squares off (Review Focus 4)', () => {
    expect(evaluateExit(pos(), at1515, 101, params).exit).toBe('INTRADAY_AUTO_SQUAREOFF');
    expect(evaluateExit(pos(), at1514, 101, params).exit).toBeNull();
  });

  it('reaching +1R moves the stop to entry; a later return to entry exits BREAKEVEN_STOP_HIT', () => {
    const up = evaluateExit(pos({ highestSinceEntry: 102 }), at1514, 102, params);
    expect(up).toEqual({ exit: null, newStop: 100 });
    expect(evaluateExit(pos({ stop: 100, highestSinceEntry: 102 }), at1514, 100, params).exit).toBe('BREAKEVEN_STOP_HIT');
  });

  it('target reached gives TARGET_HIT', () => {
    expect(evaluateExit(pos(), at1514, 104, params).exit).toBe('TARGET_HIT');
  });

  it('stop before breakeven gives STOP_LOSS_HIT', () => {
    expect(evaluateExit(pos(), at1514, 97, params).exit).toBe('STOP_LOSS_HIT');
  });

  it('profit lock at 90% progress raises the stop to 70% of target distance; later drop is TRAILING_STOP_PROFIT_HIT', () => {
    const locked = evaluateExit(pos({ highestSinceEntry: 103.7 }), at1514, 103.7, params);
    expect(locked.newStop).toBe(102.8);
    expect(evaluateExit(pos({ stop: 102.8, highestSinceEntry: 103.7 }), at1514, 102.5, params).exit).toBe(
      'TRAILING_STOP_PROFIT_HIT',
    );
  });

  it('holding past maxHoldMinutes gives MAX_HOLD_EXIT', () => {
    const openedAt = new Date(at1514.getTime() - 241 * 60_000);
    expect(evaluateExit(pos({ openedAt }), at1514, 100.5, { ...params, maxHoldMinutes: 240 }).exit).toBe('MAX_HOLD_EXIT');
  });
});
