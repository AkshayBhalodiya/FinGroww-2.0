import { SetupDirection } from '@atp/types';
import { OhlcvBar } from '../indicators';
import { BreakoutStrategyService } from '../breakout-strategy.service';
import * as check from '../../setups/verify-candidate';
import { replayScanner } from './scanner-replay';

const at = (i: number) => new Date(Date.UTC(2025, 0, 1, 3, 45) + i * 86_400_000).toISOString();
const bar = (i: number, open: number, high: number, low: number, close: number): OhlcvBar => ({ openTime: at(i), open, high, low, close, volume: 1000 });
const flat = Array.from({ length: 90 }, (_, i) => bar(i, 100, 101, 99, 100));
const setup = { direction: SetupDirection.BUY, entryZone: { min: 99, max: 101 }, stopLoss: 95, targets: [108, 112], score: 80 };
/** Signals once, on the bar at index 89. */
const strategy = {
  evaluateDirectionalSetup: (window: OhlcvBar[]) => (window[window.length - 1].openTime === at(89) ? setup : null),
} as unknown as BreakoutStrategyService;
const replay = (after: OhlcvBar[]) => replayScanner(strategy, [...flat, ...after], 'X', new Map(), () => true, 0);

describe('scanner replay', () => {
  beforeEach(() => jest.spyOn(check, 'verifyCandidate').mockReturnValue({ passed: true } as check.CandidateCheck));
  afterEach(() => jest.restoreAllMocks());

  it('books at the second target', () => {
    const [t] = replay([bar(90, 100, 101, 99, 100), bar(91, 101, 113, 100, 112)]);
    expect(t).toMatchObject({ entry: 100, exit: 112, reason: 'TARGET', priority: 80 });
  });

  it('moves the stop up after progress to the first target, so a reversal no longer loses', () => {
    const [t] = replay([bar(90, 100, 101, 99, 100), bar(91, 101, 107, 100, 106), bar(92, 104, 104, 90, 91)]);
    expect(t.reason).toBe('STOP');
    expect(t.exit).toBeGreaterThan(100);
  });

  it('buys nothing when the trend is weak', () => {
    const after = [bar(90, 100, 101, 99, 100), bar(91, 101, 113, 100, 112)];
    expect(replayScanner(strategy, [...flat, ...after], 'X', new Map(), () => true)).toEqual([]);
  });

  it('buys nothing when the history check fails', () => {
    jest.spyOn(check, 'verifyCandidate').mockReturnValue({ passed: false } as check.CandidateCheck);
    expect(replay([bar(90, 100, 101, 99, 100), bar(91, 101, 113, 100, 112)])).toEqual([]);
  });
});
