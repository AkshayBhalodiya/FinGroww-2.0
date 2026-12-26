import { SetupDirection } from '@atp/types';
import { availableQuantity, computeFill, reconcileAccount, round2 } from './paper-fill';

describe('computeFill', () => {
  it('BUY 10 @ 1000: slippage 0.5, fill 1000.5, charges 23.00, cash -10028.00', () => {
    const fill = computeFill(SetupDirection.BUY, 1000, 10);
    expect(fill.slippage).toBe(0.5);
    expect(fill.fillPrice).toBe(1000.5);
    expect(fill.charges).toBe(23);
    expect(fill.cashDelta).toBe(-10028);
  });

  it('SELL 10 @ 1000: fill 999.5, cash 9972.00', () => {
    const fill = computeFill(SetupDirection.SELL, 1000, 10);
    expect(fill.fillPrice).toBe(999.5);
    expect(fill.cashDelta).toBe(9972);
  });
});

describe('reconcileAccount', () => {
  it('sums initial balance and every ledger cash delta to the paisa', () => {
    expect(reconcileAccount(100000, [-10028, 500])).toBe(90472);
  });

  it('rounds the result to 2 decimals', () => {
    expect(reconcileAccount(0.1, [0.2])).toBe(0.3);
  });
});

describe('round2', () => {
  it('rounds half-up at the second decimal using the epsilon guard', () => {
    expect(round2(1.005)).toBe(1.01);
  });
});

describe('availableQuantity', () => {
  it('subtracts pending SELL quantity from holdings', () => {
    expect(availableQuantity(10, 4)).toBe(6);
  });
  it('never goes below zero', () => {
    expect(availableQuantity(3, 5)).toBe(0);
  });
});
