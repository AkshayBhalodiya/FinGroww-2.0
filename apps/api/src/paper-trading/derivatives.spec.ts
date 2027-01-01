import {
  contractProblem,
  contractSymbol,
  dueForExpiryExit,
  expiryDates,
  investedValue,
  modelPrice,
  parseContract,
  planDerivative,
} from './derivatives';

/** Monday 28 Dec 2026, 11:00 IST. */
const now = new Date('2026-12-28T05:30:00Z');

describe('contract symbols', () => {
  it.each(['NIFTY-20270105-24500-CE', 'BANKNIFTY-20270126-FUT', 'FINNIFTY-20270125-28200-PE', 'MIDCPNIFTY-20270125-FUT'])('round-trips %s', (s) => {
    expect(contractSymbol(parseContract(s)!)).toBe(s);
  });
  it.each(['RELIANCE', 'BAJAJ-AUTO', 'M&M', 'NIFTY', 'RELIANCE-20270126-FUT'])('treats %s as not a contract', (s) => {
    expect(parseContract(s)).toBeNull();
  });
});

describe('expiries', () => {
  it('lists NIFTY weekly Tuesdays', () => {
    expect(expiryDates('NIFTY', 'OPTION', now)).toEqual(['2026-12-29', '2027-01-05', '2027-01-12']);
  });
  it('uses the last Tuesday of the month for BANKNIFTY and all futures, moving off holidays', () => {
    // 26 Jan 2027 is Republic Day, so January expires on Monday the 25th.
    expect(expiryDates('BANKNIFTY', 'OPTION', now)).toEqual(['2026-12-29', '2027-01-25', '2027-02-23']);
    expect(expiryDates('NIFTY', 'FUTURE', now, 2)).toEqual(['2026-12-29', '2027-01-25']);
  });
  it.each(['FINNIFTY', 'MIDCPNIFTY'] as const)('lists only month-end expiries for %s', (underlying) => {
    expect(expiryDates(underlying, 'OPTION', now)).toEqual(['2026-12-29', '2027-01-25', '2027-02-23']);
  });
  it('is due for exit from 15:15 IST on expiry day', () => {
    const c = parseContract('NIFTY-20261229-24500-CE')!;
    expect(dueForExpiryExit(c, new Date('2026-12-29T09:44:00Z'))).toBe(false);
    expect(dueForExpiryExit(c, new Date('2026-12-29T09:45:00Z'))).toBe(true);
  });
});

describe('contractProblem', () => {
  const problem = (symbol: string, quantity: number) => contractProblem(parseContract(symbol)!, quantity, 24500, now);
  it('accepts a listed contract in whole lots', () => {
    expect(problem('NIFTY-20270105-24500-CE', 130)).toBeNull();
  });
  it.each([
    ['part lots', 'NIFTY-20270105-24500-CE', 10, 'lots of 65'],
    ['a date that is not an expiry', 'NIFTY-20270106-24500-CE', 65, 'not an upcoming expiry'],
    ['an off-step strike', 'NIFTY-20270105-24525-CE', 65, 'multiples of 50'],
    ['a far strike', 'NIFTY-20270105-40000-CE', 65, 'too far'],
  ])('refuses %s', (_label, symbol, quantity, message) => {
    expect(problem(symbol, quantity)).toContain(message);
  });
});

describe('FINNIFTY and MIDCPNIFTY contracts', () => {
  const problem = (symbol: string, quantity: number, spot: number) => contractProblem(parseContract(symbol)!, quantity, spot, now);

  it.each([
    ['FINNIFTY-20270125-28200-CE', 60, 28170],
    ['MIDCPNIFTY-20270125-14225-CE', 120, 14190],
  ])('accepts one lot of %s', (symbol, quantity, spot) => {
    expect(problem(symbol, quantity, spot)).toBeNull();
  });
  it.each([
    ['FINNIFTY-20270125-28200-CE', 65, 28170, 'lots of 60'],
    ['MIDCPNIFTY-20270125-14225-CE', 60, 14190, 'lots of 120'],
    ['FINNIFTY-20270125-28225-CE', 60, 28170, 'multiples of 50'],
    ['MIDCPNIFTY-20270125-14210-CE', 120, 14190, 'multiples of 25'],
    ['FINNIFTY-20270105-28200-CE', 60, 28170, 'not an upcoming expiry'],
  ])('refuses %s x %i', (symbol, quantity, spot, message) => {
    expect(problem(symbol, quantity, spot)).toContain(message);
  });
});

describe('modelPrice', () => {
  const ce = parseContract('NIFTY-20270105-24500-CE')!;
  const pe = parseContract('NIFTY-20270105-24500-PE')!;

  it('obeys put-call parity', () => {
    const spot = 24500;
    const years = (new Date('2027-01-05T15:30:00+05:30').getTime() - now.getTime()) / (365 * 86_400_000);
    const diff = modelPrice(ce, spot, 14, now) - modelPrice(pe, spot, 14, now);
    expect(Math.abs(diff - (spot - 24500 * Math.exp(-0.065 * years)))).toBeLessThan(0.2);
  });
  it('rises with volatility and is intrinsic value after expiry', () => {
    expect(modelPrice(ce, 24500, 20, now)).toBeGreaterThan(modelPrice(ce, 24500, 12, now));
    const later = new Date('2027-01-06T05:30:00Z');
    expect(modelPrice(ce, 24600, 14, later)).toBe(100);
    expect(modelPrice(pe, 24600, 14, later)).toBe(0.05);
  });
  it('prices a future above spot before expiry', () => {
    expect(modelPrice(parseContract('NIFTY-20270125-FUT')!, 24500, 14, now)).toBeGreaterThan(24500);
  });
});

describe('planDerivative', () => {
  const base = { symbol: 'NIFTY-20270105-24500-CE', price: 150, stopLoss: 105, target: 217.5, equity: 100_000, availableCash: 100_000, riskPercent: 5 };

  it('buys whole lots inside the risk budget', () => {
    expect(planDerivative(base)).toEqual({ ok: true, quantity: 65, stopLoss: 105, target: 217.5 });
  });
  it('refuses when one lot risks more than the budget', () => {
    expect(planDerivative({ ...base, riskPercent: 1 })).toMatchObject({ ok: false, reason: expect.stringContaining('1 lot risks') });
  });
  it('sizes by balance when asked, ignoring the risk budget', () => {
    expect(planDerivative({ ...base, riskPercent: 1, sizing: 'BALANCE' })).toMatchObject({ ok: true, quantity: 130 });
    // One lot above the 25% share is still taken when the cash covers it, and refused when it does not.
    expect(planDerivative({ ...base, equity: 20_000, availableCash: 20_000, sizing: 'BALANCE' })).toMatchObject({ ok: true, quantity: 65 });
    expect(planDerivative({ ...base, availableCash: 5_000, sizing: 'BALANCE' })).toMatchObject({ ok: false });
  });

  it("sizes a future with the user's margin rate", () => {
    const future = { symbol: 'NIFTY-20270125-FUT', price: 1000, stopLoss: 990, target: 1020, equity: 100_000, availableCash: 100_000, riskPercent: 5, sizing: 'BALANCE' as const };

    // One lot of 65 needs about ₹9,770 at 15%, ₹19,520 at 30%, so 25% of the money buys 2 lots or 1.
    expect(planDerivative(future)).toMatchObject({ ok: true, quantity: 130 });
    expect(planDerivative({ ...future, marginRate: 0.3 })).toMatchObject({ ok: true, quantity: 65 });
  });

  it('blocks only margin for a future', () => {
    expect(investedValue('NIFTY-20270125-FUT', 65, 24000)).toBe(234000);
    expect(investedValue('RELIANCE', 10, 1000)).toBe(10000);
  });
});
