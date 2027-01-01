import { PaperOrderDto, SetupDirection, pairPaperTrades, paperExitText, paperSymbolLabel } from '@atp/types';

const order = (o: Partial<PaperOrderDto>): PaperOrderDto => ({
  id: 'o',
  accountId: 'a',
  symbol: 'RELIANCE',
  side: SetupDirection.BUY,
  orderType: 'MARKET',
  quantity: 10,
  requestedPrice: 100,
  slippage: 0,
  charges: 20,
  status: 'FILLED',
  label: 'SIMULATED',
  createdAt: '2026-12-29T05:00:00.000Z',
  ...o,
});

describe('pairPaperTrades', () => {
  it('pairs a buy and a sell into one round trip with P&L after both sides of charges', () => {
    const why = { strategy: 'BREAKOUT', points: ['Closed above resistance'] };
    const { holdings, closed } = pairPaperTrades([
      order({ id: 'b', fillPrice: 100, why }),
      order({ id: 's', side: SetupDirection.SELL, fillPrice: 90, createdAt: '2026-12-29T07:00:00.000Z', exitReason: 'AI_STOP_LOSS_HIT' }),
    ]);
    expect(holdings).toEqual([]);
    expect(closed).toEqual([
      expect.objectContaining({ buyPrice: 100, sellPrice: 90, quantity: 10, charges: 40, pnl: -140, pnlPercent: -14, why }),
    ]);
  });

  it('keeps the unsold part of a position with its share of the buy charges', () => {
    const { holdings, closed } = pairPaperTrades([
      order({ id: 's', side: SetupDirection.SELL, quantity: 4, fillPrice: 110, charges: 5, createdAt: '2026-12-29T07:00:00.000Z' }),
      order({ id: 'b', fillPrice: 100, stopLoss: 95, targetPrice: 120 }),
    ]);
    expect(closed[0]).toMatchObject({ quantity: 4, charges: 13, pnl: 27 });
    expect(holdings[0]).toMatchObject({ quantity: 6, averagePrice: 100, buyCharges: 12, stopLoss: 95, targetPrice: 120 });
  });

  it('ignores orders that did not fill', () => {
    expect(pairPaperTrades([order({ status: 'PENDING' })])).toEqual({ holdings: [], closed: [] });
  });
});

describe('paper text', () => {
  it('names contracts and exits in plain words', () => {
    expect(paperSymbolLabel('BANKNIFTY-20270125-63200-CE')).toBe('BANKNIFTY 63200 Call · expiry 25 Jan 2027');
    expect(paperSymbolLabel('NIFTY-20270105-FUT')).toBe('NIFTY Future · expiry 5 Jan 2027');
    expect(paperSymbolLabel('FINNIFTY-20270125-28200-PE')).toBe('FINNIFTY 28200 Put · expiry 25 Jan 2027');
    expect(paperSymbolLabel('MIDCPNIFTY-20270125-FUT')).toBe('MIDCPNIFTY Future · expiry 25 Jan 2027');
    expect(paperSymbolLabel('RELIANCE')).toBe('RELIANCE');
    expect(paperExitText('AI_STOP_LOSS_HIT')).toBe('Stop loss hit');
    expect(paperExitText(undefined)).toBe('Sold by you');
  });
});
