import { parseTip, tipSellQuantity } from '@atp/types';

describe('parseTip', () => {
  it('reads a buy tip as before', () => {
    expect(parseTip('BUY RELIANCE above 1,300 SL 1280 TGT 1340/1360')).toMatchObject({
      side: 'BUY', symbol: 'RELIANCE', entry: 1300, trigger: true, stopLoss: 1280, targets: [1340, 1360],
    });
  });

  it('stays a buy when it only mentions booking at a target', () => {
    expect(parseTip('NIFTY 25300 CE above 100 SL 80 TGT 130, book 50% at first target')?.side).toBe('BUY');
  });

  it.each([
    ['SELL RELIANCE', 'RELIANCE', 100],
    ['Exit RELIANCE now', 'RELIANCE', 100],
    ['EXIT ALL IN TCS', 'TCS', 100],
    ['Book 50% RELIANCE', 'RELIANCE', 50],
    ['sell half INFY', 'INFY', 50],
    ['book 25% profit in SBIN', 'SBIN', 25],
  ])('reads "%s" as a sale', (text, symbol, sellPct) => {
    expect(parseTip(text)).toMatchObject({ side: 'SELL', symbol, sellPct });
  });

  it('reads a sale of an option', () => {
    expect(parseTip('Book 50% NIFTY 25300 CE @ 140')).toMatchObject({ side: 'SELL', symbol: 'NIFTY', strike: 25300, optionType: 'CE', sellPct: 50 });
  });

  it.each([
    'Move SL RELIANCE to 1250',
    'move RELIANCE stop loss to 1250',
    'RELIANCE trail SL to ₹1,250',
    'Shift stoploss in RELIANCE to 1250',
  ])('reads "%s" as a new stop-loss', (text) => {
    expect(parseTip(text)).toMatchObject({ side: 'MOVE_STOP', symbol: 'RELIANCE', stopLoss: 1250 });
  });

  it('gives nothing when no symbol is named', () => {
    expect(parseTip('book profits now')).toBeNull();
    expect(parseTip('good morning')).toBeNull();
  });
});

describe('tipSellQuantity', () => {
  it('sells the asked share in whole lots', () => {
    expect(tipSellQuantity(100, 50, 1)).toBe(50);
    expect(tipSellQuantity(195, 50, 65)).toBe(65);
    expect(tipSellQuantity(65, 100, 65)).toBe(65);
  });

  it('sells nothing when the share is under one lot', () => {
    expect(tipSellQuantity(65, 50, 65)).toBe(0);
  });
});
