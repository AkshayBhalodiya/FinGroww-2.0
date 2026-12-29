import { parseHoldingsCsv, reportCard, SetupStatus } from '@atp/types';

describe('reportCard', () => {
  it('groups decided setups by IST month and strategy', () => {
    const rows = reportCard([
      { strategy: 'BREAKOUT', status: SetupStatus.TARGET_1_REACHED, closedAt: new Date('2026-07-10T05:00:00Z') },
      { strategy: 'BREAKOUT', status: SetupStatus.STOP_REACHED, closedAt: new Date('2026-07-11T05:00:00Z') },
      { strategy: 'BREAKOUT', status: SetupStatus.EXPIRED, closedAt: new Date('2026-07-12T05:00:00Z') },
      // 01:00 IST on 1 August.
      { strategy: 'PULLBACK', status: SetupStatus.TARGET_1_REACHED, closedAt: new Date('2026-07-31T19:30:00Z') },
    ]);
    expect(rows).toEqual([
      { month: '2026-08', strategy: 'PULLBACK', targetHit: 1, stopped: 0, successPercent: 100 },
      { month: '2026-07', strategy: 'BREAKOUT', targetHit: 1, stopped: 1, successPercent: 50 },
    ]);
  });
});

describe('parseHoldingsCsv', () => {
  it('reads a broker export with quoted amounts and reports bad rows', () => {
    const csv = [
      '"Instrument","Qty.","Avg. cost","LTP"',
      '"RELIANCE","10","1,250.50","1,300"',
      '"TCS-EQ","5","3500",""',
      '"BAD","0","10","10"',
    ].join('\n');
    expect(parseHoldingsCsv(csv)).toEqual({
      holdings: [
        { symbol: 'RELIANCE', sector: 'OTHER', quantity: 10, averageCost: 1250.5, currentPrice: 1300 },
        { symbol: 'TCS', sector: 'OTHER', quantity: 5, averageCost: 3500, currentPrice: 3500 },
      ],
      skipped: [4],
    });
  });

  it('says what is wrong with a file it cannot read', () => {
    expect(parseHoldingsCsv('a,b\n1,2').error).toBeDefined();
  });
});
