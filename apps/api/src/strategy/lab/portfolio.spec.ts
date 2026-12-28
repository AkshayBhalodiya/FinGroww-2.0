import { OhlcvBar } from '../indicators';
import { LabTrade } from './engine';
import { beatsNifty, byYear, simulatePortfolio } from './portfolio';

const at = (i: number) => Date.UTC(2025, 0, 1, 3, 45) + i * 86_400_000;
const day = (i: number) => new Date(at(i)).toISOString().slice(0, 10);
const index: OhlcvBar[] = [100, 110, 88, 99].map((close, i) => ({
  openTime: new Date(at(i)).toISOString(), open: close, high: close, low: close, close, volume: 1,
}));
const trade = (symbol: string, entry: number, exit: number, from = 0, to = 2): LabTrade => ({
  symbol, entry, exit, stop: entry * 0.9, entryTime: at(from), exitTime: at(to), r: 0, reason: 'RULE',
});

describe('lab portfolio', () => {
  it('grows cash by the trade result after charges and compares with holding the index', () => {
    const p = simulatePortfolio([trade('A', 100, 120)], () => 100, index)!;
    // 1% of 1,00,000 risked over a ₹10 stop buys 100 shares: about ₹2,000 less costs.
    expect(p.finalValue).toBeGreaterThan(101_900);
    expect(p.finalValue).toBeLessThan(102_000);
    expect(p.niftyFinalValue).toBe(99_000);
    expect(p.niftyMaxDrawdownPercent).toBe(20);
  });

  it('marks open positions at the close, so a fall inside a winning trade still shows', () => {
    const p = simulatePortfolio([trade('A', 100, 120, 0, 3)], (_s, d) => (d === day(2) ? 50 : 100), index)!;
    expect(p.maxDrawdownPercent).toBeGreaterThan(4.9);
  });

  it('takes no more than five positions at once', () => {
    const many = ['A', 'B', 'C', 'D', 'E', 'F', 'G'].map((s) => trade(s, 100, 100));
    expect(simulatePortfolio(many, () => 100, index)!.tradesTaken).toBe(5);
  });

  it('passes a profitable strategy only if it also beat holding the index', () => {
    const p = simulatePortfolio([trade('A', 100, 120)], () => 100, index)!;
    expect(beatsNifty(p)).toBe(true);
    expect(beatsNifty({ ...p, niftyFinalValue: p.finalValue })).toBe(false);
    expect(beatsNifty(null)).toBe(false);
  });

  it('averages results by entry year', () => {
    const rows = byYear([{ ...trade('A', 1, 1), r: 1 }, { ...trade('B', 1, 1), r: -0.5 }]);
    expect(rows).toEqual([{ year: 2025, trades: 2, avgR: 0.25 }]);
  });
});
