import { comeBackLegLevels, comeBackSignal } from '@atp/types';

const both = { orb: { side: 'CE' as const, tier: 'C' as const }, range: { side: 'PE' as const } };
const desk = { strategies: ['orb', 'range'], confirmation: 'TIERED' as const };

describe('breakout desk choices', () => {
  it('prefers the breakout, and uses only the strategies switched on', () => {
    expect(comeBackSignal(both, desk)).toEqual({ strategy: 'orb', side: 'CE' });
    expect(comeBackSignal(both, { ...desk, strategies: ['range'] })).toEqual({ strategy: 'range', side: 'PE' });
    expect(comeBackSignal(both, { ...desk, strategies: [] })).toBeNull();
  });

  it('asks a breakout to clear the previous day or the 5-day level when told to', () => {
    const only = (tier: 'A' | 'B' | 'C') => ({ orb: { side: 'CE' as const, tier }, range: null });
    const takes = (confirmation: 'TIERED' | 'DAY' | 'FIVE_DAY') => (['A', 'B', 'C'] as const).filter((t) => comeBackSignal(only(t), { ...desk, confirmation }));
    expect(takes('TIERED')).toEqual(['A', 'B', 'C']);
    expect(takes('DAY')).toEqual(['A', 'B']);
    expect(takes('FIVE_DAY')).toEqual(['A']);
    // A breakout that is not confirmed leaves the range move.
    expect(comeBackSignal(both, { ...desk, confirmation: 'DAY' })).toEqual({ strategy: 'range', side: 'PE' });
  });

  it('puts the stop below the option price and the target a multiple of that risk above it', () => {
    expect(comeBackLegLevels(100, { stopPct: 15, targetR: 2 })).toEqual({ stopLoss: 85, target: 130 });
    expect(comeBackLegLevels(83.3, { stopPct: 20, targetR: 2 })).toEqual({ stopLoss: 66.65, target: 116.6 });
  });
});
