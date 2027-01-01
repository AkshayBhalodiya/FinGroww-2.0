import { ScannersService } from './scanners.service';

describe('long-term picks record', () => {
  const pick = (symbol: string, lastPrice: number, score: number) => ({ symbol, name: symbol, lastPrice, score, zone: 'PULLBACK' });
  const picks = Array.from({ length: 12 }, (_, i) => pick(`S${i}`, 100, 90 - i));

  function build(stored: Array<Record<string, unknown>>) {
    const model = {
      exists: async ({ day }: { day: string }) => stored.some((r) => r.day === day),
      insertMany: async (rows: Array<Record<string, unknown>>) => { stored.push(...rows); },
      find: () => ({ sort: () => ({ limit: async () => stored }) }),
    };
    const service = new ScannersService({} as never, {} as never, {} as never, undefined, undefined, model as never);
    return service;
  }

  it('keeps the top ten of a day once', async () => {
    const stored: Array<Record<string, unknown>> = [];
    const service = build(stored);
    const scan = jest.spyOn(service as never, 'scanLongTerm').mockResolvedValue({ picks } as never);

    await service.recordLongTermPicks('2026-12-31');
    await service.recordLongTermPicks('2026-12-31');

    expect(scan).toHaveBeenCalledTimes(1);
    expect(stored).toHaveLength(10);
    expect(stored[0]).toEqual({ day: '2026-12-31', symbol: 'S0', name: 'S0', price: 100, score: 90, zone: 'PULLBACK' });
  });

  it('shows each past pick against its price now, and none when a price is gone', async () => {
    const row = (symbol: string) => ({ day: '2026-12-01', symbol, name: symbol, price: 200, score: 80, zone: 'PULLBACK' });
    const service = build([row('UP'), row('GONE')]);
    jest.spyOn(service, 'longTermPicks').mockResolvedValue({ picks: [pick('UP', 230, 70)] } as never);

    expect(await service.longTermRecord()).toEqual([
      { day: '2026-12-01', symbol: 'UP', name: 'UP', score: 80, price: 200, priceNow: 230, changePercent: 15 },
      { day: '2026-12-01', symbol: 'GONE', name: 'GONE', score: 80, price: 200, priceNow: null, changePercent: null },
    ]);
  });
});
