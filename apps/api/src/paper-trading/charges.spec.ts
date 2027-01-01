import { statutoryCharges } from './charges';

// Worked by hand from the rates in charges.ts, with ₹20 brokerage.
describe('statutory charges', () => {
  it('charges a delivery buy STT, exchange, SEBI, stamp duty and GST', () => {
    // 100 + 3.07 + 0.10 + 15 + 18% of (20 + 3.07 + 0.10)
    expect(statutoryCharges('DELIVERY', 'BUY', 100_000, 20)).toBe(122.34);
  });

  it('charges intraday STT on the sale only, and no stamp duty there', () => {
    expect(statutoryCharges('INTRADAY', 'SELL', 100_000, 20)).toBe(32.34);
    // 3.07 + 0.10 + 3 + 4.17
    expect(statutoryCharges('INTRADAY', 'BUY', 100_000, 20)).toBe(10.34);
  });

  it('uses the option rates on the premium', () => {
    expect(statutoryCharges('OPTION', 'SELL', 10_000, 20)).toBe(22.8);
  });

  it('uses the futures rates on the whole contract value', () => {
    expect(statutoryCharges('FUTURE', 'BUY', 1_000_000, 20)).toBe(46.37);
  });
});
