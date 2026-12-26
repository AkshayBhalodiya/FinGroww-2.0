import { toTradesCsv } from './paper-csv';

describe('toTradesCsv', () => {
  const row = (overrides: Partial<Parameters<typeof toTradesCsv>[0][number]> = {}) => ({
    symbol: 'RELIANCE',
    side: 'BUY',
    quantity: 10,
    price: 1000.5,
    fees: 12.3,
    filledAt: '2026-12-26T04:00:00.000Z',
    ...overrides,
  });

  it('writes the header and a SIMULATED label on every row', () => {
    const csv = toTradesCsv([row()]);
    const [header, data] = csv.trimEnd().split('\r\n');
    expect(header).toBe('symbol,side,quantity,price,fees,filledAt,label');
    expect(data).toBe('RELIANCE,BUY,10,1000.5,12.3,2026-12-26T04:00:00.000Z,SIMULATED');
  });

  it('prefixes formula-leading text so a spreadsheet does not run it (Review Focus 2)', () => {
    const csv = toTradesCsv([row({ symbol: '=HYPERLINK("x")' }), row({ symbol: '+SUM(A1)' }), row({ symbol: '-1+1' }), row({ symbol: '@cmd' })]);
    const rows = csv.trimEnd().split('\r\n').slice(1);
    expect(rows[0].startsWith(`"'=HYPERLINK(""x"")"`)).toBe(true);
    expect(rows[1].startsWith(`'+SUM(A1)`)).toBe(true);
    expect(rows[2].startsWith(`'-1+1`)).toBe(true);
    expect(rows[3].startsWith(`'@cmd`)).toBe(true);
  });

  it('quotes values that contain a comma, quote or newline', () => {
    const csv = toTradesCsv([row({ symbol: 'A,B"C' })]);
    expect(csv.trimEnd().split('\r\n')[1].startsWith('"A,B""C",')).toBe(true);
  });

  it('does not prefix negative numbers, which are numeric cells', () => {
    const csv = toTradesCsv([row({ price: -5, fees: 0 })]);
    expect(csv.trimEnd().split('\r\n')[1]).toBe('RELIANCE,BUY,10,-5,0,2026-12-26T04:00:00.000Z,SIMULATED');
  });
});
