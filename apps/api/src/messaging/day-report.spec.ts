import { PaperOrderDto, SetupDirection, paperDay } from '@atp/types';
import { eveningReportDue, formatDayReport } from './messaging.rules';

let n = 0;
const order = (side: SetupDirection, price: number, createdAt: string, extra: Partial<PaperOrderDto> = {}) =>
  ({ id: `o${++n}`, accountId: 'a1', symbol: 'TCS', side, quantity: 10, requestedPrice: price, fillPrice: price, charges: 20, status: 'FILLED', createdAt, ...extra }) as PaperOrderDto;

describe('paperDay', () => {
  it('lists the buys and finished trades of one IST day with their profit after charges', () => {
    const day = paperDay(
      [
        order(SetupDirection.BUY, 100, '2026-06-12T05:00:00Z'),
        order(SetupDirection.SELL, 110, '2026-06-15T05:00:00Z'),
        // 20:00 UTC on the 14th is already the 15th in India.
        order(SetupDirection.BUY, 200, '2026-06-14T20:00:00Z', { symbol: 'INFY' }),
      ],
      '2026-06-15',
    );

    expect(day.bought.map((o) => o.symbol)).toEqual(['INFY']);
    expect(day.sold).toHaveLength(1);
    expect(day.realised).toBe(60);
  });

  it('does not pair a sell in one account with a buy in another', () => {
    const day = paperDay(
      [order(SetupDirection.BUY, 100, '2026-06-15T04:00:00Z'), order(SetupDirection.SELL, 110, '2026-06-15T05:00:00Z', { accountId: 'a2' })],
      '2026-06-15',
    );
    expect(day.sold).toEqual([]);
  });
});

describe('evening report', () => {
  it('is due once, after the market closes on a trading day', () => {
    const afterClose = new Date('2026-06-15T10:30:00Z'); // 16:00 IST, Monday
    expect(eveningReportDue(afterClose)).toBe(true);
    expect(eveningReportDue(afterClose, '2026-06-15')).toBe(false);
    expect(eveningReportDue(new Date('2026-06-15T09:00:00Z'))).toBe(false);
    expect(eveningReportDue(new Date('2026-06-13T10:30:00Z'))).toBe(false);
  });

  it('says what was bought and sold and the result', () => {
    const text = formatDayReport(
      paperDay(
        [order(SetupDirection.BUY, 100, '2026-06-15T04:00:00Z'), order(SetupDirection.SELL, 90, '2026-06-15T05:00:00Z', { exitReason: 'AI_STOP_LOSS_HIT' })],
        '2026-06-15',
      ),
    );
    expect(text).toContain('Bought:');
    expect(text).toContain('TCS qty 10 at ₹90');
    expect(text).toContain('Stop loss hit');
    expect(text).toContain('Result of finished trades: -₹140');
  });
});
